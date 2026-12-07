<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaListCommand extends Command
{
    protected $signature = 'qa:list
        {--status=open : Filter by status (open, in_progress, resolved, verified, wont_fix, all)}
        {--severity=all : Filter by severity (critical, high, medium, low, all)}
        {--search= : Search reference, title, URL, component, or reporter}
        {--limit=20 : Maximum number of issues to return}
        {--json : Output as JSON}';

    protected $description = 'List reported QA issues with filters for developer or AI triage.';

    public function handle(QaReportService $service): int
    {
        $limit = min(100, max(1, (int) $this->option('limit')));
        $paginator = $service->paginate([
            'status' => (string) $this->option('status'),
            'severity' => (string) $this->option('severity'),
            'search' => (string) ($this->option('search') ?? ''),
        ], $limit);

        $items = collect($paginator->items())->map(static fn ($report): array => [
            'id' => $report->id,
            'reference' => $report->reference,
            'status' => $report->status,
            'severity' => $report->severity,
            'category' => $report->category,
            'title' => $report->title,
            'page_url' => $report->page_url,
            'inertia_component' => $report->inertia_component,
            'reporter' => trim(($report->reporter_name ?? 'Guest').($report->reporter_email ? " <{$report->reporter_email}>" : '')),
            'created_at' => $report->created_at?->toIso8601String(),
        ])->all();

        if ($this->option('json')) {
            $this->line((string) json_encode(['total' => $paginator->total(), 'items' => $items], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        if ($items === []) {
            $this->info('No QA reports match the current filters.');

            return self::SUCCESS;
        }

        $this->table(
            ['Ref', 'Status', 'Severity', 'Title', 'Component / Route', 'Reporter'],
            array_map(static fn (array $row): array => [
                $row['reference'],
                $row['status'],
                $row['severity'],
                mb_strimwidth((string) $row['title'], 0, 48, '…'),
                mb_strimwidth((string) ($row['inertia_component'] ?: $row['page_url']), 0, 36, '…'),
                mb_strimwidth((string) $row['reporter'], 0, 28, '…'),
            ], $items)
        );

        return self::SUCCESS;
    }
}
