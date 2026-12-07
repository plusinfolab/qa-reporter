<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaResolveCommand extends Command
{
    protected $signature = 'qa:resolve
        {identifier : Report ID or reference (e.g. QA-0001)}
        {--status=resolved : Target status (resolved, verified, in_progress, wont_fix, open)}
        {--note= : Resolution summary or fix notes}
        {--commit= : Git commit hash or PR reference}
        {--git : Auto-detect current git HEAD short SHA when --commit is omitted}
        {--by= : Name of resolver recorded in accountability audit}';

    protected $description = 'Update a QA report status and record resolution accountability.';

    public function handle(QaReportService $service): int
    {
        $status = (string) $this->option('status');
        if (! in_array($status, QaIssueReport::STATUSES, true)) {
            $this->error('Invalid status. Allowed: '.implode(', ', QaIssueReport::STATUSES));

            return self::FAILURE;
        }

        $report = $service->findByIdentifier((string) $this->argument('identifier'));

        $actor = trim((string) ($this->option('by') ?? ''));
        if ($actor === '') {
            $gitAuthor = trim((string) @shell_exec('git config user.name 2>/dev/null'));
            $actor = $gitAuthor !== '' ? $gitAuthor : 'AI Agent';
        }

        $commit = $this->option('commit');
        if (($commit === null || $commit === '') && $this->option('git')) {
            $sha = trim((string) @shell_exec('git rev-parse --short HEAD 2>/dev/null'));
            if ($sha !== '' && preg_match('/^[0-9a-f]{6,40}$/i', $sha) === 1) {
                $commit = $sha;
            }
        }

        $updated = $service->updateReport($report, [
            'status' => $status,
            'resolved_by' => $actor,
            'resolution_commit' => $commit,
            'resolution_notes' => $this->option('note'),
        ], $actor, 'cli_agent');

        $commitLabel = $updated->resolution_commit ? " @ {$updated->resolution_commit}" : '';
        $this->info("Updated {$updated->reference} -> {$updated->status} (by {$actor}{$commitLabel}).");

        return self::SUCCESS;
    }
}
