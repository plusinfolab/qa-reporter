<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class QaDoctorCommand extends Command
{
    protected $signature = 'qa:doctor';

    protected $description = 'Verify QA Reporter environment safety, storage writability, database tables, and Vite assets.';

    public function handle(QaAccessGate $gate): int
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

        $manifestPath = public_path('build/manifest.json');
        $hasHostViteBundle = File::isFile($manifestPath)
            && str_contains(File::get($manifestPath), 'packages/qa-reporter/resources/js/standalone.tsx');
        $hasPackageDistBundle = File::isFile(__DIR__.'/../../../dist/.vite/manifest.json');
        $hasPublishedBundle = File::isFile(public_path('vendor/qa-reporter/.vite/manifest.json'));
        $assetsReady = $hasPackageDistBundle || $hasPublishedBundle || $hasHostViteBundle;
        $assetsDetail = $hasPackageDistBundle
            ? 'Self-contained package dist/ ready'
            : ($hasHostViteBundle ? 'Host Vite bundle built' : 'Missing dist bundle');

        $this->table(
            ['Check', 'Status', 'Details'],
            [
                ['Environment', app()->environment(), $gate->isEnabled() ? 'ENABLED' : 'DISABLED (fail-closed)'],
                ['Production Safety', app()->isProduction() ? 'PROD' : 'NON-PROD', config('qa-reporter.allow_in_production') ? 'WARN: allowed in prod' : 'OK (404 in production)'],
                ['Database Tables', $tablesOk ? 'PASS' : 'FAIL', $tablesOk ? 'qa_issue_reports + upgrade columns present' : 'Run php artisan migrate'],
                ['Storage Disk ('.$disk.')', $writable ? 'PASS' : 'FAIL', $writable ? 'Writable' : 'Not writable'],
                ['Passcode Gate', (string) config('qa-reporter.triage_passcode', '') !== '' ? 'SET' : 'UNSET', 'Needed for staging /_qa/login'],
                ['Bearer MCP Token', (string) config('qa-reporter.api_token', '') !== '' ? 'SET' : 'UNSET', 'Needed for remote HTTP MCP'],
                ['Standalone Package UI', $assetsReady ? 'BUILT' : 'MISSING', $assetsDetail],
            ]
        );

        return $tablesOk && $writable ? self::SUCCESS : self::FAILURE;
    }
}
