<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaResolveCommand extends Command
{
    protected $signature = 'qa:resolve
        {identifier : Report ID or reference (e.g. QA-0001)}
        {--status=resolved : Target status (resolved, verified, in_progress, wont_fix)}
        {--note= : Resolution summary or fix notes}
        {--commit= : Git commit hash or PR reference}
        {--by=AI Agent : Name of resolver recorded in accountability audit}';

    protected $description = 'Update a QA report status and record resolution accountability.';

    public function handle(QaReportService $service): int
    {
        $status = (string) $this->option('status');
        if (! in_array($status, QaIssueReport::STATUSES, true)) {
            $this->error('Invalid status. Allowed: '.implode(', ', QaIssueReport::STATUSES));

            return self::FAILURE;
        }

        $report = $service->findByIdentifier((string) $this->argument('identifier'));
        $actor = (string) ($this->option('by') ?: 'AI Agent');

        $updated = $service->updateReport($report, [
            'status' => $status,
            'resolved_by' => $actor,
            'resolution_commit' => $this->option('commit'),
            'resolution_notes' => $this->option('note'),
        ], $actor, 'cli_agent');

        $this->info("Updated {$updated->reference} -> {$updated->status} (by {$actor}).");

        return self::SUCCESS;
    }
}
