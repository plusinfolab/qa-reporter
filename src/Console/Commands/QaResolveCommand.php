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
        {--branch= : Git branch name}
        {--pr= : Pull Request reference (e.g. PR #2268)}
        {--commit= : Git commit hash or PR reference}
        {--git : Auto-detect current git branch and HEAD short SHA when omitted}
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
        $git = $this->option('git') ? $service->detectGitContext() : ['branch' => null, 'commit' => null, 'author' => null];

        $actor = trim((string) ($this->option('by') ?? ''));
        if ($actor === '') {
            $actor = $git['author'] ?: 'AI Agent';
        }

        $commit = $this->option('commit') ?: $git['commit'];
        $branch = $this->option('branch') ?: $git['branch'];

        $updated = $service->updateReport($report, [
            'status' => $status,
            'resolved_by' => $actor,
            'resolution_branch' => $branch,
            'resolution_commit' => $commit,
            'resolution_pr' => $this->option('pr'),
            'resolution_notes' => $this->option('note'),
        ], $actor, 'cli_agent');

        $branchLabel = $updated->resolution_branch ? " ({$updated->resolution_branch})" : '';
        $commitLabel = $updated->resolution_commit ? " @ {$updated->resolution_commit}" : '';
        $this->info("Updated {$updated->reference} -> {$updated->status} (by {$actor}{$branchLabel}{$commitLabel}).");

        return self::SUCCESS;
    }
}
