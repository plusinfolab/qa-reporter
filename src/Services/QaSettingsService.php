<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

/**
 * Runtime QA Reporter settings store + system health / onboarding helper.
 * Persists lightweight developer overrides inside `qa-reporter/settings.json`
 * on the configured storage disk without requiring additional migrations.
 */
class QaSettingsService
{
    private const SETTINGS_FILE = 'qa-reporter/settings.json';

    /**
     * @return array{
     *     editor: string,
     *     prune_after_days: int,
     *     auto_prune_schedule: bool,
     *     deduplicate_window_minutes: int,
     *     capture_sql_telemetry: bool,
     *     watchdog_enabled: bool,
     *     watchdog_slow_ms: int,
     *     watchdog_n_plus_one_threshold: int,
     *     webhook_url: string
     * }
     */
    public function get(): array
    {
        $defaults = [
            'editor' => (string) config('qa-reporter.editor', 'vscode'),
            'prune_after_days' => max(1, (int) config('qa-reporter.prune_after_days', 30)),
            'auto_prune_schedule' => (bool) config('qa-reporter.auto_prune_schedule', true),
            'deduplicate_window_minutes' => max(0, (int) config('qa-reporter.deduplicate_window_minutes', 0)),
            'capture_sql_telemetry' => (bool) config('qa-reporter.capture_sql_telemetry', true),
            'watchdog_enabled' => (bool) config('qa-reporter.watchdog_enabled', false),
            'watchdog_slow_ms' => max(50, (int) config('qa-reporter.watchdog_slow_ms', 250)),
            'watchdog_n_plus_one_threshold' => max(2, (int) config('qa-reporter.watchdog_n_plus_one_threshold', 5)),
            'webhook_url' => trim((string) config('qa-reporter.webhook_url', '')),
        ];

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        try {
            if (! Storage::disk($disk)->exists(self::SETTINGS_FILE)) {
                return $defaults;
            }
            $decoded = json_decode((string) Storage::disk($disk)->get(self::SETTINGS_FILE), true);
            if (! is_array($decoded)) {
                return $defaults;
            }
        } catch (\Throwable) {
            return $defaults;
        }

        return [
            'editor' => is_string($decoded['editor'] ?? null) && $decoded['editor'] !== '' ? $decoded['editor'] : $defaults['editor'],
            'prune_after_days' => isset($decoded['prune_after_days']) ? max(1, (int) $decoded['prune_after_days']) : $defaults['prune_after_days'],
            'auto_prune_schedule' => array_key_exists('auto_prune_schedule', $decoded) ? (bool) $decoded['auto_prune_schedule'] : $defaults['auto_prune_schedule'],
            'deduplicate_window_minutes' => isset($decoded['deduplicate_window_minutes']) ? max(0, (int) $decoded['deduplicate_window_minutes']) : $defaults['deduplicate_window_minutes'],
            'capture_sql_telemetry' => array_key_exists('capture_sql_telemetry', $decoded) ? (bool) $decoded['capture_sql_telemetry'] : $defaults['capture_sql_telemetry'],
            'watchdog_enabled' => array_key_exists('watchdog_enabled', $decoded) ? (bool) $decoded['watchdog_enabled'] : $defaults['watchdog_enabled'],
            'watchdog_slow_ms' => isset($decoded['watchdog_slow_ms']) ? max(50, (int) $decoded['watchdog_slow_ms']) : $defaults['watchdog_slow_ms'],
            'watchdog_n_plus_one_threshold' => isset($decoded['watchdog_n_plus_one_threshold']) ? max(2, (int) $decoded['watchdog_n_plus_one_threshold']) : $defaults['watchdog_n_plus_one_threshold'],
            'webhook_url' => is_string($decoded['webhook_url'] ?? null) ? trim($decoded['webhook_url']) : $defaults['webhook_url'],
        ];
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function save(array $input): array
    {
        $current = $this->get();
        $next = [
            'editor' => is_string($input['editor'] ?? null) ? (string) $input['editor'] : $current['editor'],
            'prune_after_days' => isset($input['prune_after_days']) ? max(1, min(365, (int) $input['prune_after_days'])) : $current['prune_after_days'],
            'auto_prune_schedule' => array_key_exists('auto_prune_schedule', $input) ? (bool) $input['auto_prune_schedule'] : $current['auto_prune_schedule'],
            'deduplicate_window_minutes' => isset($input['deduplicate_window_minutes']) ? max(0, min(10080, (int) $input['deduplicate_window_minutes'])) : $current['deduplicate_window_minutes'],
            'capture_sql_telemetry' => array_key_exists('capture_sql_telemetry', $input) ? (bool) $input['capture_sql_telemetry'] : $current['capture_sql_telemetry'],
            'watchdog_enabled' => array_key_exists('watchdog_enabled', $input) ? (bool) $input['watchdog_enabled'] : $current['watchdog_enabled'],
            'watchdog_slow_ms' => isset($input['watchdog_slow_ms']) ? max(50, min(10000, (int) $input['watchdog_slow_ms'])) : $current['watchdog_slow_ms'],
            'watchdog_n_plus_one_threshold' => isset($input['watchdog_n_plus_one_threshold']) ? max(2, min(100, (int) $input['watchdog_n_plus_one_threshold'])) : $current['watchdog_n_plus_one_threshold'],
            'webhook_url' => array_key_exists('webhook_url', $input) ? trim((string) ($input['webhook_url'] ?? '')) : $current['webhook_url'],
        ];

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        Storage::disk($disk)->put(
            self::SETTINGS_FILE,
            (string) json_encode($next, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)
        );

        return $next;
    }

    /**
     * Collect live setup & security status without leaking secret token/passcode values.
     *
     * @return list<array{key: string, label: string, ok: bool, detail: string}>
     */
    public function healthChecks(): array
    {
        $disk = (string) config('qa-reporter.storage_disk', 'local');
        $writable = false;
        try {
            $probe = 'qa-reporter/.doctor-probe';
            Storage::disk($disk)->put($probe, 'ok');
            $writable = Storage::disk($disk)->exists($probe);
            Storage::disk($disk)->delete($probe);
        } catch (\Throwable) {
            $writable = false;
        }

        $tablesOk = false;
        try {
            DB::connection()->getPdo();
            $tablesOk = Schema::hasTable('qa_issue_reports')
                && Schema::hasTable('qa_issue_events')
                && Schema::hasColumn('qa_issue_reports', 'fingerprint');
        } catch (\Throwable) {
            $tablesOk = false;
        }

        $hasPackageDist = File::isFile(__DIR__.'/../../dist/.vite/manifest.json');
        $hasPublishedDist = File::isFile(public_path('vendor/qa-reporter/.vite/manifest.json'));
        $hasHostVite = File::isFile(public_path('build/manifest.json'))
            && str_contains((string) File::get(public_path('build/manifest.json')), 'packages/qa-reporter/resources/js/standalone.tsx');

        $assetsReady = $hasPackageDist || $hasPublishedDist || $hasHostVite;
        $passcodeSet = (string) config('qa-reporter.triage_passcode', '') !== '';
        $apiTokenSet = (string) config('qa-reporter.api_token', '') !== '';
        $mcpRegistered = File::isFile(base_path('.mcp.json'))
            && str_contains((string) File::get(base_path('.mcp.json')), 'qa-reporter');

        return [
            [
                'key' => 'tables',
                'label' => 'Database Tables & Migrations',
                'ok' => $tablesOk,
                'detail' => $tablesOk ? 'qa_issue_reports & audit events ready' : 'Run php artisan migrate',
            ],
            [
                'key' => 'storage',
                'label' => 'Storage Disk ('.$disk.')',
                'ok' => $writable,
                'detail' => $writable ? 'Screenshots & WebP crops writable' : 'Storage disk not writable',
            ],
            [
                'key' => 'assets',
                'label' => 'Standalone UI Bundle',
                'ok' => $assetsReady,
                'detail' => $hasPackageDist ? 'Prebuilt package dist/ ready' : ($hasHostVite ? 'Host Vite bundle ready' : 'Build package assets'),
            ],
            [
                'key' => 'passcode',
                'label' => 'Staging Triage Passcode',
                'ok' => $passcodeSet,
                'detail' => $passcodeSet ? 'QA_REPORTER_TRIAGE_PASSCODE configured' : 'Set QA_REPORTER_TRIAGE_PASSCODE for /_qa/login on staging',
            ],
            [
                'key' => 'mcp_token',
                'label' => 'Bearer MCP Token',
                'ok' => $apiTokenSet,
                'detail' => $apiTokenSet ? 'QA_REPORTER_API_TOKEN configured' : 'Set QA_REPORTER_API_TOKEN for remote HTTP MCP',
            ],
            [
                'key' => 'mcp_config',
                'label' => 'Local MCP Registration (.mcp.json)',
                'ok' => $mcpRegistered,
                'detail' => $mcpRegistered ? 'Registered qa-reporter stdio server' : 'Run php artisan qa:install --mcp',
            ],
            [
                'key' => 'production_guard',
                'label' => 'Production Fail-Closed Safety',
                'ok' => ! (bool) config('qa-reporter.allow_in_production', false),
                'detail' => config('qa-reporter.allow_in_production', false) ? 'Allowed in production (review config)' : 'Disabled automatically in production (404)',
            ],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function onboardingSnippets(string $prefix): array
    {
        $cleanPrefix = '/'.trim($prefix, '/');
        $mcpUrl = url($cleanPrefix.'/mcp');

        return [
            'composer' => "{\n    \"repositories\": [\n        {\n            \"type\": \"vcs\",\n            \"url\": \"https://github.com/plusinfolab/qa-reporter\"\n        }\n    ]\n}\n\ncomposer require skillbloomer/qa-reporter:^0.3",
            'install' => "php artisan qa:install --migrate --write-env --mcp\nphp artisan qa:doctor",
            'env' => "QA_REPORTER_ENABLED=true\nQA_REPORTER_ENVIRONMENTS=local,staging\nQA_REPORTER_PUBLIC_SUBMISSION=true\nQA_REPORTER_TRIAGE_GUARDS=admin\nQA_REPORTER_TRIAGE_PASSCODE=replace-with-strong-passcode\nQA_REPORTER_API_TOKEN=replace-with-strong-token",
            'mcp_stdio' => "{\n    \"mcpServers\": {\n        \"qa-reporter\": {\n            \"command\": \"php\",\n            \"args\": [\"artisan\", \"mcp:start\", \"qa-reporter\"]\n        }\n    }\n}",
            'mcp_http' => "Endpoint: {$mcpUrl}\nHeader: Authorization: Bearer <QA_REPORTER_API_TOKEN>",
            'cli' => "php artisan qa:list\nphp artisan qa:show QA-0001\nphp artisan qa:prompt QA-0001\nphp artisan qa:resolve QA-0001 --commit=abc1234 --notes=\"Fixed\"",
        ];
    }
}
