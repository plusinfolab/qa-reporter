<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Support\Facades\File;

/**
 * Extracts sanitized tail error lines or correlated request traces from the
 * Laravel application log files without exposing credentials or secrets.
 */
class LaravelLogExcerptService
{
    public function __construct(
        private readonly PayloadRedactor $redactor,
    ) {}

    /**
     * Collect recent errors matching any provided request IDs, or recent error
     * entries when no matching request ID is found.
     *
     * @param  list<string>  $requestIds
     */
    public function capture(?string $primaryRequestId = null, array $requestIds = []): ?string
    {
        $logPath = $this->resolveLatestLogFile();
        if ($logPath === null || ! File::isReadable($logPath)) {
            return null;
        }

        $tailLines = $this->readTailLines($logPath, max(400, (int) config('qa-reporter.log_excerpt_lines', 60) * 6));
        if ($tailLines === []) {
            return null;
        }

        $needles = array_values(array_unique(array_filter(array_merge(
            [$primaryRequestId],
            $requestIds
        ))));

        $maxLines = max(20, (int) config('qa-reporter.log_excerpt_lines', 60));
        $matched = [];

        if ($needles !== []) {
            foreach ($tailLines as $line) {
                foreach ($needles as $needle) {
                    if ($needle !== '' && str_contains($line, $needle)) {
                        $matched[] = $line;

                        break;
                    }
                }
            }
        }

        if ($matched === []) {
            $matched = $this->extractRecentErrorLines($tailLines, $maxLines);
            if ($matched !== []) {
                array_unshift($matched, '[Fallback: recent app log errors — no entries matched request_id]');
            }
        } else {
            $matched = array_slice($matched, -$maxLines);
        }

        if ($matched === []) {
            return null;
        }

        return $this->redactor->redactString(implode("\n", $matched));
    }

    private function resolveLatestLogFile(): ?string
    {
        $daily = storage_path('logs/laravel-'.date('Y-m-d').'.log');
        if (File::exists($daily)) {
            return $daily;
        }

        $single = storage_path('logs/laravel.log');
        if (File::exists($single)) {
            return $single;
        }

        $files = File::glob(storage_path('logs/laravel-*.log'));
        if ($files === false || $files === []) {
            return null;
        }

        usort($files, static fn (string $a, string $b): int => filemtime($b) <=> filemtime($a));

        return $files[0] ?? null;
    }

    /**
     * @return list<string>
     */
    private function readTailLines(string $path, int $maxLines): array
    {
        $size = @filesize($path);
        if (! is_int($size) || $size <= 0) {
            return [];
        }

        $bytesToRead = min($size, 262144);
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            return [];
        }

        try {
            if ($bytesToRead < $size) {
                fseek($handle, -$bytesToRead, SEEK_END);
            }
            $content = stream_get_contents($handle);
        } finally {
            fclose($handle);
        }

        if (! is_string($content) || $content === '') {
            return [];
        }

        $lines = preg_split('/\r\n|\r|\n/', trim($content)) ?: [];

        return array_slice($lines, -$maxLines);
    }

    /**
     * @param  list<string>  $lines
     * @return list<string>
     */
    private function extractRecentErrorLines(array $lines, int $maxLines): array
    {
        $errorLines = [];
        $captureContext = 0;

        foreach ($lines as $line) {
            if (preg_match('/\.(ERROR|CRITICAL|ALERT|EMERGENCY)\b/', $line) === 1) {
                $errorLines[] = $line;
                $captureContext = 4;

                continue;
            }

            if ($captureContext > 0) {
                $errorLines[] = $line;
                $captureContext--;
            }
        }

        return array_slice($errorLines, -$maxLines);
    }
}
