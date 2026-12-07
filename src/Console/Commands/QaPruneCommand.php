<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use SkillBloomer\QaReporter\Models\QaIssueReport;

class QaPruneCommand extends Command
{
    protected $signature = 'qa:prune
        {--days=30 : Prune issues older than this many days}
        {--status=resolved,verified,wont_fix : Comma-separated statuses eligible for pruning}
        {--dry-run : Show matching count without deleting}';

    protected $description = 'Clean up old closed QA reports and their stored screenshot/video files.';

    public function handle(): int
    {
        $days = max(1, (int) $this->option('days'));
        $statuses = array_values(array_filter(array_map('trim', explode(',', (string) $this->option('status')))));
        $cutoff = now()->subDays($days);

        $query = QaIssueReport::query()->where('updated_at', '<', $cutoff);
        if ($statuses !== []) {
            $query->whereIn('status', $statuses);
        }

        $count = $query->count();
        if ($this->option('dry-run')) {
            $this->info("[Dry Run] Would prune {$count} QA report(s) older than {$days} day(s).");

            return self::SUCCESS;
        }

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        $deleted = 0;

        $query->chunkById(100, function ($reports) use ($disk, &$deleted): void {
            foreach ($reports as $report) {
                foreach ([$report->screenshot_path, $report->video_path] as $path) {
                    if (! empty($path)) {
                        Storage::disk($disk)->delete($path);
                    }
                }
                $report->delete();
                $deleted++;
            }
        });

        $this->info("Pruned {$deleted} QA report(s) and cleaned attached media.");

        return self::SUCCESS;
    }
}
