<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;
use SkillBloomer\QaReporter\Services\QaSettingsService;

class QaPruneCommand extends Command
{
    protected $signature = 'qa:prune
        {--days= : Prune issues older than this many days (defaults to configured retention)}
        {--status=resolved,verified,wont_fix : Comma-separated statuses eligible for pruning}
        {--dry-run : Show matching count without deleting}';

    protected $description = 'Clean up old closed QA reports and their stored screenshot/video files.';

    public function handle(QaSettingsService $settings, QaReportService $service): int
    {
        $daysOption = $this->option('days');
        $days = ($daysOption !== null && $daysOption !== '')
            ? max(1, (int) $daysOption)
            : max(1, (int) $settings->get()['prune_after_days']);

        $statuses = array_values(array_filter(array_map('trim', explode(',', (string) $this->option('status')))));
        $cutoff = now()->subDays($days);

        if ($this->option('dry-run')) {
            $query = QaIssueReport::query()->where('updated_at', '<', $cutoff);
            if ($statuses !== []) {
                $query->whereIn('status', $statuses);
            }
            $count = $query->count();
            $this->info("[Dry Run] Would prune {$count} QA report(s) older than {$days} day(s).");

            return self::SUCCESS;
        }

        $deleted = $service->pruneClosedReports($days, $statuses);

        $this->info("Pruned {$deleted} QA report(s) older than {$days} day(s) and cleaned attached media.");

        return self::SUCCESS;
    }
}
