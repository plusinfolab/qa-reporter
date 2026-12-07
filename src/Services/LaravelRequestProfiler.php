<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;

/**
 * Lightweight per-request SQL & exception telemetry recorder keyed by X-Request-Id.
 * Captures sanitized SQL templates (zero raw parameter bindings), N+1 counts, slow
 * queries, and logged exceptions so QA issues retain exact server trace context.
 */
class LaravelRequestProfiler
{
    private bool $installed = false;

    private ?string $activeRequestId = null;

    private int $queryCount = 0;

    private float $totalQueryMs = 0.0;

    /**
     * @var array<string, int>
     */
    private array $normalizedCounts = [];

    /**
     * @var list<array{sql: string, time_ms: float, slow: bool}>
     */
    private array $notableQueries = [];

    /**
     * @var list<array{level: string, message: string}>
     */
    private array $exceptions = [];

    public function __construct(
        private readonly QaSettingsService $settings,
    ) {}

    public function install(): void
    {
        if ($this->installed) {
            return;
        }
        $this->installed = true;

        $opts = $this->settings->get();
        if (! $opts['capture_sql_telemetry'] && ! $opts['watchdog_enabled']) {
            return;
        }

        try {
            DB::listen(function (QueryExecuted $query): void {
                if ($this->activeRequestId === null) {
                    return;
                }

                $this->queryCount++;
                $timeMs = round($query->time, 2);
                $this->totalQueryMs += $timeMs;

                $sanitized = $this->sanitizeSql($query->sql);
                if (str_contains($sanitized, 'qa_issue_reports') || str_contains($sanitized, 'qa_issue_events')) {
                    return;
                }

                $this->normalizedCounts[$sanitized] = ($this->normalizedCounts[$sanitized] ?? 0) + 1;

                if (($timeMs >= 25.0 || count($this->notableQueries) < 12) && count($this->notableQueries) < 25) {
                    $this->notableQueries[] = [
                        'sql' => mb_strimwidth($sanitized, 0, 220, '…'),
                        'time_ms' => $timeMs,
                        'slow' => $timeMs >= 40.0,
                    ];
                }
            });

            Event::listen(MessageLogged::class, function (MessageLogged $event): void {
                if ($this->activeRequestId === null) {
                    return;
                }
                if (! in_array(strtolower($event->level), ['error', 'critical', 'alert', 'emergency'], true)) {
                    return;
                }
                if (count($this->exceptions) < 6) {
                    $this->exceptions[] = [
                        'level' => $event->level,
                        'message' => mb_strimwidth($event->message, 0, 600, '…'),
                    ];
                }
            });
        } catch (\Throwable) {
            // Safely degrade if DB/Event dispatcher isn't ready yet.
        }
    }

    public function beginRequest(string $requestId): void
    {
        $this->install();
        $this->activeRequestId = $requestId;
        $this->queryCount = 0;
        $this->totalQueryMs = 0.0;
        $this->normalizedCounts = [];
        $this->notableQueries = [];
        $this->exceptions = [];
    }

    public function flushRequest(?string $requestId = null): void
    {
        $id = $requestId ?? $this->activeRequestId;
        if ($id === null || $id === '') {
            return;
        }

        if ($this->queryCount === 0 && $this->exceptions === []) {
            $this->activeRequestId = null;

            return;
        }

        $opts = $this->settings->get();
        $nPlusOne = [];
        foreach ($this->normalizedCounts as $sql => $count) {
            if ($count >= 4) {
                $nPlusOne[] = [
                    'count' => $count,
                    'sql' => mb_strimwidth($sql, 0, 180, '…'),
                ];
            }
        }

        $tracePayload = [
            'query_count' => $this->queryCount,
            'total_query_ms' => round($this->totalQueryMs, 2),
            'n_plus_one_warnings' => array_slice($nPlusOne, 0, 6),
            'notable_queries' => $this->notableQueries,
            'exceptions' => $this->exceptions,
        ];

        if ($opts['watchdog_enabled']) {
            $alerts = [];
            if ($this->totalQueryMs >= $opts['watchdog_slow_ms']) {
                $alerts[] = "Total SQL time {$this->totalQueryMs}ms exceeded {$opts['watchdog_slow_ms']}ms threshold";
            }
            foreach ($this->normalizedCounts as $sql => $count) {
                if ($count >= $opts['watchdog_n_plus_one_threshold']) {
                    $alerts[] = "Possible N+1 ({$count}x): ".mb_strimwidth($sql, 0, 110, '…');
                }
            }
            if ($alerts !== []) {
                $tracePayload['watchdog_alerts'] = array_slice($alerts, 0, 6);
            }
        }

        try {
            Cache::put(
                $this->cacheKey($id),
                $tracePayload,
                now()->addMinutes(15),
            );
        } catch (\Throwable) {
            // Do not interrupt HTTP response if cache is temporarily unavailable.
        }

        $this->activeRequestId = null;
    }

    /**
     * @param  list<string>  $requestIds
     * @return array<string, mixed>|null
     */
    public function retrieveForRequestIds(?string $primaryId, array $requestIds = []): ?array
    {
        $candidates = array_values(array_unique(array_filter(array_merge([$primaryId], $requestIds))));
        foreach (array_reverse($candidates) as $id) {
            try {
                $data = Cache::get($this->cacheKey((string) $id));
                if (is_array($data)) {
                    return $data;
                }
            } catch (\Throwable) {
                continue;
            }
        }

        return null;
    }

    private function cacheKey(string $requestId): string
    {
        return 'qa_reporter_trace:'.$requestId;
    }

    private function sanitizeSql(string $sql): string
    {
        $clean = preg_replace("/'[^']*'/", '?', $sql) ?? $sql;

        return preg_replace('/\s+/', ' ', trim($clean)) ?? $clean;
    }
}
