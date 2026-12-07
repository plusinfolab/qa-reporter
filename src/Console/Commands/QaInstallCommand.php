<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class QaInstallCommand extends Command
{
    protected $signature = 'qa:install
        {--publish : Publish config/qa-reporter.php to application config/}
        {--assets : Publish prebuilt QA console/widget assets to public/vendor/qa-reporter}
        {--migrate : Run pending package migrations}
        {--mcp : Register qa-reporter inside .mcp.json}
        {--vite : Inspect Vite / Inertia integration & print @qa-reporter SPA setup}
        {--write-env : Append generated QA_REPORTER_TRIAGE_PASSCODE and QA_REPORTER_API_TOKEN to .env if missing}';

    protected $description = 'Configure QA Reporter migrations, prebuilt assets, secure tokens, and MCP agent setup.';

    public function handle(): int
    {
        if ($this->option('publish')) {
            $this->call('vendor:publish', [
                '--tag' => 'qa-reporter-config',
                '--force' => false,
            ]);
        }

        if ($this->option('assets')) {
            $this->call('vendor:publish', [
                '--tag' => 'qa-reporter-assets',
                '--force' => true,
            ]);
        }

        if ($this->option('migrate')) {
            $this->call('migrate', ['--no-interaction' => true]);
        }

        $passcode = (string) config('qa-reporter.triage_passcode', '');
        $apiToken = (string) config('qa-reporter.api_token', '');
        $generatedPasscode = $passcode !== '' ? $passcode : 'qa-'.Str::random(12);
        $generatedToken = $apiToken !== '' ? $apiToken : 'qat_'.Str::random(32);

        if ($this->option('write-env') && File::isFile(base_path('.env'))) {
            $envContent = File::get(base_path('.env'));
            $appends = [];
            if (! str_contains($envContent, 'QA_REPORTER_TRIAGE_PASSCODE=')) {
                $appends[] = 'QA_REPORTER_TRIAGE_PASSCODE='.$generatedPasscode;
            }
            if (! str_contains($envContent, 'QA_REPORTER_API_TOKEN=')) {
                $appends[] = 'QA_REPORTER_API_TOKEN='.$generatedToken;
            }
            if ($appends !== []) {
                File::append(base_path('.env'), "\n".implode("\n", $appends)."\n");
                $this->info('Appended QA_REPORTER credentials to .env');
            } else {
                $this->line('.env already defines QA_REPORTER credentials.');
            }
        }

        if ($this->option('mcp')) {
            $mcpPath = base_path('.mcp.json');
            $mcpData = ['mcpServers' => []];
            if (File::isFile($mcpPath)) {
                $decoded = json_decode((string) File::get($mcpPath), true);
                if (is_array($decoded)) {
                    $mcpData = $decoded;
                }
            }
            if (! is_array($mcpData['mcpServers'] ?? null)) {
                $mcpData['mcpServers'] = [];
            }
            $mcpData['mcpServers']['qa-reporter'] = [
                'command' => 'php',
                'args' => ['artisan', 'mcp:start', 'qa-reporter'],
            ];
            File::put($mcpPath, json_encode($mcpData, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
            $this->info('Registered qa-reporter in .mcp.json');
        }

        if ($this->option('vite')) {
            $this->newLine();
            $this->info('Vite / Inertia Integration Check:');
            $hasInertia = File::isFile(base_path('resources/js/inertia.tsx')) || File::isFile(base_path('resources/js/app.tsx'));
            if ($hasInertia) {
                $this->line('Detected Inertia entrypoint. Add alias in vite.config.js + tsconfig.json to load @qa-reporter directly:');
                $this->line("  resolve.alias: { '@qa-reporter': '/vendor/skillbloomer/qa-reporter/resources/js' }");
                $this->line('  Or leave ui_driver=auto to serve prebuilt package dist/ automatically with zero Vite changes.');
            } else {
                $this->line('Blade / standard HTML detected — prebuilt package dist/ auto-injects automatically (no Vite config needed).');
            }
        }

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');

        $this->newLine();
        $this->info('QA Reporter setup summary:');
        $this->table(
            ['Setting', 'Value'],
            [
                ['Triage Board URL', url('/'.$prefix)],
                ['HTTP MCP Endpoint', url('/'.$prefix.'/mcp')],
                ['Local Artisan MCP Command', 'php artisan mcp:start qa-reporter'],
                ['Tables Migrated', Schema::hasTable('qa_issue_reports') ? 'Yes' : 'No (run php artisan migrate)'],
                ['Recommended Passcode', $generatedPasscode],
                ['Recommended API Bearer Token', $generatedToken],
            ]
        );

        $mcpConfig = [
            'mcpServers' => [
                'qa-reporter' => [
                    'command' => 'php',
                    'args' => ['artisan', 'mcp:start', 'qa-reporter'],
                ],
            ],
        ];

        $this->line('MCP Client Config (.mcp.json / Cursor / Claude / Antigravity):');
        $this->line((string) json_encode($mcpConfig, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }
}
