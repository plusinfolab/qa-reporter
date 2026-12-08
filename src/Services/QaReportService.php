<?php

namespace SkillBloomer\QaReporter\Services;

use Carbon\CarbonInterface;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use SkillBloomer\QaReporter\Models\QaIssueEvent;
use SkillBloomer\QaReporter\Models\QaIssueReport;

/**
 * Shared business service for creating, querying, updating, commenting, and resolving
 * QA issue reports across HTTP controllers, Artisan CLI, and MCP tools.
 */
class QaReportService
{
    public function __construct(
        private readonly QaAccessGate $gate,
        private readonly DeviceContextResolver $deviceResolver,
        private readonly PayloadRedactor $redactor,
        private readonly LaravelLogExcerptService $logExtractor,
        private readonly SourceLocationResolver $sourceResolver,
        private readonly LaravelRequestProfiler $profiler,
        private readonly QaWebhookNotifier $webhookNotifier,
        private readonly QaSettingsService $settings,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function createFromRequest(Request $request, array $data): QaIssueReport
    {
        $reporter = $this->gate->resolveReporter($request);
        $device = $this->deviceResolver->resolve($request, (array) ($data['device_context'] ?? []));

        $networkCalls = $this->redactor->redactArray((array) ($data['network_calls'] ?? []));
        $requestIds = [];
        foreach ($networkCalls as $call) {
            if (is_array($call) && ! empty($call['request_id']) && is_string($call['request_id'])) {
                $requestIds[] = $call['request_id'];
            }
        }

        $primaryRequestId = ! empty($data['request_id'])
            ? (string) $data['request_id']
            : ($requestIds !== [] ? (string) end($requestIds) : ($request->attributes->get('qa_request_id') ?: null));

        $elementContext = (array) ($data['element_context'] ?? []);
        $firstTargetScreenshotPath = null;
        if (isset($elementContext['screenshot_data_url']) && is_string($elementContext['screenshot_data_url'])) {
            unset($elementContext['screenshot_data_url']);
        }
        if (is_array($elementContext['targets'] ?? null)) {
            foreach ($elementContext['targets'] as $tIdx => $targetEntry) {
                if (! is_array($targetEntry)) {
                    continue;
                }
                if (! empty($targetEntry['screenshot_data_url']) && is_string($targetEntry['screenshot_data_url'])) {
                    $savedTargetShot = $this->storeScreenshot($targetEntry['screenshot_data_url']);
                    if ($savedTargetShot !== null) {
                        $targetEntry['screenshot_path'] = $savedTargetShot;
                        if ($firstTargetScreenshotPath === null) {
                            $firstTargetScreenshotPath = $savedTargetShot;
                        }
                    }
                }
                unset($targetEntry['screenshot_data_url']);
                $elementContext['targets'][$tIdx] = $targetEntry;
            }
        }
        $elementContext = $this->redactor->redactArray($elementContext);
        $consoleErrors = $this->redactor->redactArray((array) ($data['console_errors'] ?? []));
        $pageState = $this->redactor->redactArray((array) ($data['page_state'] ?? []));

        $sourceContext = $this->sourceResolver->resolve(
            (string) $data['page_url'],
            isset($data['route_name']) ? (string) $data['route_name'] : null,
            isset($data['inertia_component']) ? (string) $data['inertia_component'] : null,
            $elementContext,
        );
        $pageState['source_context'] = $sourceContext;

        $includeTelemetry = array_key_exists('include_telemetry', $data) ? (bool) $data['include_telemetry'] : true;
        $hasActionableConsole = array_filter(
            $consoleErrors,
            static fn (mixed $err): bool => is_array($err) && (($err['tier'] ?? '') !== 'background')
        ) !== [];
        $hasActionableNetwork = array_filter(
            $networkCalls,
            static fn (mixed $call): bool => is_array($call)
                && (($call['tier'] ?? '') !== 'background')
                && (((int) ($call['status'] ?? 0) >= 400) || (($call['ok'] ?? true) === false))
        ) !== [];
        $hasClientErrors = $hasActionableConsole || $hasActionableNetwork;

        $backendTrace = $includeTelemetry || $hasClientErrors
            ? $this->profiler->retrieveForRequestIds($primaryRequestId, $requestIds)
            : null;
        if ($backendTrace !== null) {
            $pageState['backend_trace'] = $this->redactor->redactArray($backendTrace);
        }

        $fingerprint = $this->computeFingerprint($data, $elementContext, $consoleErrors, $networkCalls);
        $dedupWindow = max(0, (int) $this->settings->get()['deduplicate_window_minutes']);

        $reporterName = $reporter['name'] ?? (! empty($data['reporter_name']) ? (string) $data['reporter_name'] : 'Guest Reporter');
        $reporterEmail = $reporter['email'] ?? (! empty($data['reporter_email']) ? (string) $data['reporter_email'] : null);
        $reporterGuard = $reporter['guard'] ?? 'guest';

        if ($dedupWindow > 0) {
            $existing = QaIssueReport::query()
                ->where('fingerprint', $fingerprint)
                ->whereIn('status', [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS])
                ->where('created_at', '>=', now()->subMinutes($dedupWindow))
                ->latest('id')
                ->first();

            if ($existing !== null) {
                $existing->increment('occurrence_count');
                QaIssueEvent::query()->create([
                    'qa_issue_report_id' => $existing->id,
                    'event_type' => 're_reported',
                    'actor_name' => $reporterName,
                    'actor_type' => $reporterGuard,
                    'note' => 'Duplicate signature reported: '.trim((string) $data['title']),
                    'meta' => [
                        'occurrence_count' => $existing->occurrence_count,
                        'page_url' => (string) $data['page_url'],
                    ],
                ]);

                return $existing->fresh(['events']) ?? $existing;
            }
        }

        $screenshotPath = $this->storeScreenshot((string) ($data['screenshot_data_url'] ?? ''));
        if ($screenshotPath === null && $firstTargetScreenshotPath !== null) {
            $screenshotPath = $firstTargetScreenshotPath;
        }
        $videoPath = $this->storeVideo((string) ($data['video_data_url'] ?? ''));

        $report = QaIssueReport::query()->create([
            'title' => trim((string) $data['title']),
            'description' => isset($data['description']) ? trim((string) $data['description']) : null,
            'severity' => (string) ($data['severity'] ?? 'medium'),
            'status' => QaIssueReport::STATUS_OPEN,
            'category' => (string) ($data['category'] ?? 'bug'),
            'fingerprint' => $fingerprint,
            'occurrence_count' => 1,
            'environment' => app()->environment(),
            'page_url' => (string) $data['page_url'],
            'route_name' => $data['route_name'] ?? null,
            'inertia_component' => $data['inertia_component'] ?? null,
            'request_id' => $primaryRequestId,
            'reporter_guard' => $reporterGuard,
            'reporter_user_id' => $reporter['id'] ?? null,
            'reporter_name' => $reporterName,
            'reporter_email' => $reporterEmail,
            'reporter_role' => $reporter['role'] ?? 'guest',
            'effective_owner_id' => $reporter['effective_owner_id'] ?? null,
            'reporter_ip' => $device['ip'],
            'device_summary' => $device['summary'],
            'device_context' => $this->redactor->redactArray($device['context']),
            'element_context' => $elementContext,
            'page_state' => $pageState,
            'console_errors' => $consoleErrors,
            'network_calls' => $networkCalls,
            'server_log_excerpt' => ($includeTelemetry || $hasClientErrors || $backendTrace !== null)
                ? $this->logExtractor->capture($primaryRequestId, $requestIds)
                : null,
            'screenshot_path' => $screenshotPath,
            'video_path' => $videoPath,
        ]);

        QaIssueEvent::query()->create([
            'qa_issue_report_id' => $report->id,
            'event_type' => 'reported',
            'actor_name' => $report->reporter_name,
            'actor_type' => $report->reporter_guard,
            'note' => 'Reported on '.$report->page_url,
            'meta' => [
                'severity' => $report->severity,
                'category' => $report->category,
                'has_screenshot' => $screenshotPath !== null,
                'has_video' => $videoPath !== null,
            ],
        ]);

        $this->webhookNotifier->notify('created', $report);

        return $report;
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(array $filters = [], int $perPage = 25): LengthAwarePaginator
    {
        $status = (string) ($filters['status'] ?? '');
        $severity = (string) ($filters['severity'] ?? '');
        $category = (string) ($filters['category'] ?? '');
        $component = trim((string) ($filters['component'] ?? ''));
        $search = trim((string) ($filters['search'] ?? ''));
        $resolvedBy = trim((string) ($filters['resolved_by'] ?? ''));
        $assignedTo = trim((string) ($filters['assigned_to'] ?? ''));
        $resolvedAfter = $this->parseSinceFilter(isset($filters['resolved_after']) ? (string) $filters['resolved_after'] : null);
        $createdAfter = $this->parseSinceFilter(isset($filters['created_after']) ? (string) $filters['created_after'] : null);
        $sort = (string) ($filters['sort'] ?? 'latest');

        $query = QaIssueReport::query()
            ->status($status)
            ->when($severity !== '' && $severity !== 'all', fn ($q) => $q->where('severity', $severity))
            ->when($category !== '' && $category !== 'all', fn ($q) => $q->where('category', $category))
            ->when($component !== '', fn ($q) => $q->where('inertia_component', 'like', '%'.$component.'%'))
            ->when($resolvedBy !== '', fn ($q) => $q->where('resolved_by', 'like', '%'.$resolvedBy.'%'))
            ->when($assignedTo !== '', fn ($q) => $q->where('assigned_to', 'like', '%'.$assignedTo.'%'))
            ->when($resolvedAfter !== null, fn ($q) => $q->where('resolved_at', '>=', $resolvedAfter))
            ->when($createdAfter !== null, fn ($q) => $q->where('created_at', '>=', $createdAfter))
            ->when($search !== '', function ($q) use ($search): void {
                $like = '%'.$search.'%';
                $q->where(function ($inner) use ($like): void {
                    $inner->where('reference', 'like', $like)
                        ->orWhere('title', 'like', $like)
                        ->orWhere('page_url', 'like', $like)
                        ->orWhere('inertia_component', 'like', $like)
                        ->orWhere('reporter_name', 'like', $like)
                        ->orWhere('reporter_email', 'like', $like)
                        ->orWhere('assigned_to', 'like', $like)
                        ->orWhere('resolved_by', 'like', $like)
                        ->orWhere('resolution_branch', 'like', $like)
                        ->orWhere('resolution_commit', 'like', $like)
                        ->orWhere('resolution_pr', 'like', $like);
                });
            });

        if ($sort === 'severity') {
            $query->orderByRaw("CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC")
                ->latest('id');
        } elseif ($sort === 'occurrences') {
            $query->orderByDesc('occurrence_count')->latest('id');
        } elseif ($sort === 'resolved') {
            $query->orderByDesc('resolved_at')->latest('id');
        } else {
            $query->latest('id');
        }

        return $query->paginate($perPage)->withQueryString();
    }

    private function parseSinceFilter(?string $raw): ?CarbonInterface
    {
        $val = strtolower(trim((string) $raw));
        if ($val === '') {
            return null;
        }

        return match ($val) {
            'today' => now()->startOfDay(),
            'yesterday' => now()->subDay()->startOfDay(),
            default => (static function () use ($val): ?CarbonInterface {
                if (preg_match('/^(\d+)\s*([hdw])$/', $val, $m) === 1) {
                    $n = max(1, (int) $m[1]);

                    return match ($m[2]) {
                        'h' => now()->subHours($n),
                        'd' => now()->subDays($n),
                        'w' => now()->subWeeks($n),
                    };
                }

                try {
                    return Carbon::parse($val);
                } catch (\Throwable) {
                    return null;
                }
            })(),
        };
    }

    public function findByIdentifier(string $identifier): QaIssueReport
    {
        $trimmed = trim($identifier);
        if (ctype_digit($trimmed)) {
            return QaIssueReport::query()->findOrFail((int) $trimmed);
        }

        return QaIssueReport::query()
            ->where('reference', strtoupper($trimmed))
            ->firstOrFail();
    }

    /**
     * @return Collection<int, QaIssueReport>
     */
    public function findByFile(string $fileFragment, ?string $status = 'all', int $limit = 20): Collection
    {
        $needle = trim($fileFragment);
        $query = QaIssueReport::query()->status($status)->latest('id');

        if ($needle !== '') {
            $like = '%'.$needle.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('inertia_component', 'like', $like)
                    ->orWhere('page_url', 'like', $like)
                    ->orWhere('page_state', 'like', $like)
                    ->orWhere('element_context', 'like', $like);
            });
        }

        return $query->limit(min(50, max(1, $limit)))->get();
    }

    /**
     * @return array<string, mixed>
     */
    public function stats(): array
    {
        $counts = [
            'all' => QaIssueReport::query()->count(),
            'open' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_OPEN)->count(),
            'in_progress' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_IN_PROGRESS)->count(),
            'resolved' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_RESOLVED)->count(),
            'verified' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_VERIFIED)->count(),
            'wont_fix' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_WONT_FIX)->count(),
            'critical_open' => QaIssueReport::query()
                ->whereIn('status', [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS])
                ->whereIn('severity', ['critical', 'high'])
                ->count(),
        ];

        $bySeverity = QaIssueReport::query()
            ->selectRaw('severity, count(*) as total')
            ->whereIn('status', [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS])
            ->groupBy('severity')
            ->pluck('total', 'severity')
            ->all();

        $hotspots = QaIssueReport::query()
            ->selectRaw('COALESCE(inertia_component, route_name, page_url) as target, count(*) as total')
            ->whereIn('status', [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS])
            ->groupBy('target')
            ->orderByDesc('total')
            ->limit(6)
            ->get()
            ->map(static fn ($row): array => [
                'target' => $row->target,
                'open_count' => (int) $row->total,
            ])
            ->all();

        return [
            'counts' => $counts,
            'active_by_severity' => $bySeverity,
            'hotspots' => $hotspots,
        ];
    }

    public function deleteReport(QaIssueReport $report): void
    {
        $disk = (string) config('qa-reporter.storage_disk', 'local');
        if (! empty($report->screenshot_path) && Storage::disk($disk)->exists($report->screenshot_path)) {
            Storage::disk($disk)->delete($report->screenshot_path);
        }
        if (is_array($report->element_context) && is_array($report->element_context['targets'] ?? null)) {
            foreach ($report->element_context['targets'] as $targetItem) {
                $targetPath = is_array($targetItem) ? ($targetItem['screenshot_path'] ?? null) : null;
                if (is_string($targetPath) && $targetPath !== '' && Storage::disk($disk)->exists($targetPath)) {
                    Storage::disk($disk)->delete($targetPath);
                }
            }
        }
        if (! empty($report->video_path) && Storage::disk($disk)->exists($report->video_path)) {
            Storage::disk($disk)->delete($report->video_path);
        }

        $report->events()->delete();
        $report->delete();
    }

    /**
     * Prune closed reports older than the specified retention window, deleting all stored screenshots/crops.
     *
     * @param  list<string>  $statuses
     */
    public function pruneClosedReports(
        int $days,
        array $statuses = [QaIssueReport::STATUS_RESOLVED, QaIssueReport::STATUS_VERIFIED, QaIssueReport::STATUS_WONT_FIX],
    ): int {
        $cutoff = now()->subDays(max(1, $days));
        $query = QaIssueReport::query()->where('updated_at', '<', $cutoff);
        if ($statuses !== []) {
            $query->whereIn('status', $statuses);
        }

        $deleted = 0;
        $query->chunkById(100, function (Collection $reports) use (&$deleted): void {
            foreach ($reports as $report) {
                $this->deleteReport($report);
                $deleted++;
            }
        });

        return $deleted;
    }

    /**
     * @param  array<string, mixed>  $updates
     */
    public function updateReport(
        QaIssueReport $report,
        array $updates,
        string $actorName = 'Developer',
        string $actorType = 'triage',
    ): QaIssueReport {
        $oldStatus = $report->status;
        $forceReopen = (bool) ($updates['reopen'] ?? false);
        $newStatus = isset($updates['status'])
            ? (string) $updates['status']
            : ($forceReopen ? QaIssueReport::STATUS_OPEN : $oldStatus);

        $payload = [];
        $updatableFields = [
            'status',
            'severity',
            'assigned_to',
            'started_by',
            'started_at',
            'resolved_by',
            'resolution_commit',
            'resolution_branch',
            'resolution_pr',
            'resolution_notes',
        ];
        foreach ($updatableFields as $field) {
            if (array_key_exists($field, $updates) && $updates[$field] !== null) {
                $payload[$field] = $updates[$field];
            }
        }
        if ($forceReopen && ! isset($payload['status'])) {
            $payload['status'] = QaIssueReport::STATUS_OPEN;
        }

        $closedStatuses = [QaIssueReport::STATUS_RESOLVED, QaIssueReport::STATUS_VERIFIED, QaIssueReport::STATUS_WONT_FIX];
        $wasClosed = in_array($oldStatus, $closedStatuses, true);
        $isResolving = in_array($newStatus, [QaIssueReport::STATUS_RESOLVED, QaIssueReport::STATUS_VERIFIED], true);
        $isReopening = ($wasClosed && in_array($newStatus, [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS], true))
            || ($forceReopen && in_array($newStatus, [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS], true));

        if ($newStatus === QaIssueReport::STATUS_IN_PROGRESS) {
            if ($report->started_at === null && empty($payload['started_at'])) {
                $payload['started_at'] = now();
            }
            if (empty($report->started_by) && empty($payload['started_by'])) {
                $payload['started_by'] = ! empty($payload['assigned_to']) ? $payload['assigned_to'] : $actorName;
            }
        }

        if ($isResolving && $report->resolved_at === null) {
            $payload['resolved_at'] = now();
            if (empty($payload['resolved_by'])) {
                $payload['resolved_by'] = $actorName;
            }
        } elseif ($isReopening) {
            $payload['resolved_at'] = null;
            $payload['reopened_count'] = (int) ($report->reopened_count ?? 0) + 1;
            $payload['last_reopened_at'] = now();
        } elseif (! $isResolving && array_key_exists('status', $updates) && $newStatus === QaIssueReport::STATUS_OPEN) {
            $payload['resolved_at'] = null;
        }

        $previousSnapshot = $isReopening
            ? array_filter([
                'previous_commit' => $report->resolution_commit,
                'previous_branch' => $report->resolution_branch,
                'previous_pr' => $report->resolution_pr,
                'previous_resolved_by' => $report->resolved_by,
            ], static fn (mixed $v): bool => $v !== null && $v !== '')
            : [];

        if ($payload !== []) {
            $report->fill($payload);
            $report->save();
        }

        $note = trim((string) ($updates['comment'] ?? $updates['resolution_notes'] ?? ''));
        $eventType = $isReopening
            ? 'reopened'
            : ($oldStatus !== $newStatus ? 'status_changed' : 'note_added');

        QaIssueEvent::query()->create([
            'qa_issue_report_id' => $report->id,
            'event_type' => $eventType,
            'actor_name' => $actorName,
            'actor_type' => $actorType,
            'note' => $note !== ''
                ? $note
                : ($isReopening
                    ? "Reopened from {$oldStatus} to {$newStatus}."
                    : ($oldStatus !== $newStatus ? "Status updated from {$oldStatus} to {$newStatus}." : 'Updated issue metadata.')),
            'meta' => array_merge($previousSnapshot, array_filter([
                'from_status' => $oldStatus !== $newStatus ? $oldStatus : null,
                'to_status' => $oldStatus !== $newStatus ? $newStatus : null,
                'assigned_to' => $updates['assigned_to'] ?? null,
                'started_by' => $payload['started_by'] ?? ($updates['started_by'] ?? null),
                'resolution_branch' => $updates['resolution_branch'] ?? null,
                'resolution_commit' => $updates['resolution_commit'] ?? null,
                'resolution_pr' => $updates['resolution_pr'] ?? null,
            ], static fn (mixed $v): bool => $v !== null && $v !== '')),
        ]);

        $fresh = $report->fresh(['events']) ?? $report;

        if ($oldStatus !== $newStatus && $isResolving) {
            $this->webhookNotifier->notify('resolved', $fresh);
        }

        return $fresh;
    }

    /**
     * Detect local git HEAD commit, branch, and author when running on a dev workstation.
     *
     * @return array{branch: ?string, commit: ?string, author: ?string}
     */
    public function detectGitContext(): array
    {
        $branch = trim((string) @shell_exec('git rev-parse --abbrev-ref HEAD 2>/dev/null'));
        $commit = trim((string) @shell_exec('git rev-parse --short HEAD 2>/dev/null'));
        $author = trim((string) @shell_exec('git config user.name 2>/dev/null'));

        return [
            'branch' => $branch !== '' && $branch !== 'HEAD' ? $branch : null,
            'commit' => $commit !== '' && preg_match('/^[0-9a-f]{6,40}$/i', $commit) === 1 ? $commit : null,
            'author' => $author !== '' ? $author : null,
        ];
    }

    public function addComment(
        QaIssueReport $report,
        string $comment,
        string $actorName = 'Developer',
        string $actorType = 'triage',
        string $eventType = 'comment',
    ): QaIssueEvent {
        return QaIssueEvent::query()->create([
            'qa_issue_report_id' => $report->id,
            'event_type' => $eventType,
            'actor_name' => $actorName,
            'actor_type' => $actorType,
            'note' => trim($comment),
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $elementContext
     * @param  array<int, mixed>  $consoleErrors
     * @param  array<int, mixed>  $networkCalls
     */
    private function computeFingerprint(
        array $data,
        array $elementContext,
        array $consoleErrors,
        array $networkCalls,
    ): string {
        $failedEndpoint = '';
        foreach ($networkCalls as $call) {
            if (is_array($call) && (((int) ($call['status'] ?? 0) >= 400) || (($call['ok'] ?? true) === false))) {
                $failedEndpoint = ($call['method'] ?? '').':'.($call['url'] ?? '').':'.($call['status'] ?? '');
                break;
            }
        }

        $firstConsole = '';
        if (isset($consoleErrors[0]) && is_array($consoleErrors[0])) {
            $firstConsole = mb_substr((string) ($consoleErrors[0]['message'] ?? ''), 0, 120);
        }

        $parts = [
            (string) ($data['inertia_component'] ?? ''),
            (string) ($data['route_name'] ?? ''),
            (string) ($elementContext['selector'] ?? ''),
            $failedEndpoint,
            $firstConsole,
            $failedEndpoint === '' && $firstConsole === '' ? strtolower(trim((string) ($data['title'] ?? ''))) : '',
        ];

        return hash('sha256', implode('|', $parts));
    }

    private function storeScreenshot(string $dataUrl): ?string
    {
        if ($dataUrl === '') {
            return null;
        }

        if (preg_match('/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+\/=\r\n]+)$/', $dataUrl, $matches) !== 1) {
            return null;
        }

        $extension = $matches[1] === 'jpeg' ? 'jpg' : $matches[1];
        $binary = base64_decode($matches[2], true);
        if ($binary === false || $binary === '') {
            return null;
        }

        $maxBytes = max(256, (int) config('qa-reporter.max_screenshot_kb', 4096)) * 1024;
        if (strlen($binary) > $maxBytes) {
            return null;
        }

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        $dir = trim((string) config('qa-reporter.screenshot_directory', 'qa-reporter/screenshots'), '/');
        $path = $dir.'/'.date('Y-m').'/'.Str::uuid().'.'.$extension;

        Storage::disk($disk)->put($path, $binary);

        return $path;
    }

    private function storeVideo(string $dataUrl): ?string
    {
        if ($dataUrl === '') {
            return null;
        }

        if (preg_match('/^data:video\/(webm|mp4)(?:;codecs=[^;]+)?;base64,([A-Za-z0-9+\/=\r\n]+)$/', $dataUrl, $matches) !== 1) {
            return null;
        }

        $extension = $matches[1];
        $binary = base64_decode($matches[2], true);
        if ($binary === false || $binary === '') {
            return null;
        }

        $maxBytes = max(1024, (int) config('qa-reporter.max_video_kb', 12288)) * 1024;
        if (strlen($binary) > $maxBytes) {
            return null;
        }

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        $dir = trim((string) config('qa-reporter.video_directory', 'qa-reporter/videos'), '/');
        $path = $dir.'/'.date('Y-m').'/'.Str::uuid().'.'.$extension;

        Storage::disk($disk)->put($path, $binary);

        return $path;
    }
}
