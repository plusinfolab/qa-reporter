<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaListCommand extends Command
{
    protected $signature = 'qa:list
        {--status=open : Filter by status (open, in_progress, resolved, verified, wont_fix, all)}
        {--severity=all : Filter by severity (critical, high, medium, low, all)}
        {--category=all : Filter by category}
        {--component= : Filter by Inertia component}
        {--resolved-after= : Filter issues resolved since a date or shorthand (today, 24h, 7d)}
        {--created-after= : Filter issues created since a date or shorthand (today, 24h, 7d)}
        {--resolved-by= : Filter by developer or agent who resolved the issue}
        {--sort=latest : Sort by latest, severity, occurrences, or resolved}
        {--search= : Search reference, title, URL, component, reporter, or commit}
        {--limit=20 : Maximum number of issues to return}
        {--json : Output as JSON}';

    protected $description = 'List reported QA issues with filters for developer or AI triage.';

    public function handle(QaReportService $service): int
    {
        $limit = min(100, max(1, (int) $this->option('limit')));
        $paginator = $service->paginate([
            'status' => (string) $this->option('status'),
            'severity' => (string) $this->option('severity'),
            'category' => (string) $this->option('category'),
            'component' => (string) ($this->option('component') ?? ''),
            'resolved_after' => (string) ($this->option('resolved-after') ?? ''),
            'created_after' => (string) ($this->option('created-after') ?? ''),
            'resolved_by' => (string) ($this->option('resolved-by') ?? ''),
            'sort' => (string) $this->option('sort'),
            'search' => (string) ($this->option('search') ?? ''),
        ], $limit);

        $items = collect($paginator->items())->map(static fn ($report): array => [
            'id' => $report->id,
            'reference' => $report->reference,
            'status' => $report->status,
            'severity' => $report->severity,
            'category' => $report->category,
            'occurrences' => $report->occurrence_count ?? 1,
            'title' => $report->title,
            'page_url' => $report->page_url,
            'inertia_component' => $report->inertia_component,
            'reporter' => trim(($report->reporter_name ?? 'Guest').($report->reporter_email ? " <{$report->reporter_email}>" : '')),
            'resolved_by' => $report->resolved_by,
            'resolution_commit' => $report->resolution_commit,
            'resolution_notes' => $report->resolution_notes,
            'resolved_at' => $report->resolved_at?->toIso8601String(),
            'created_at' => $report->created_at?->toIso8601String(),
        ])->all();

        if ($this->option('json')) {
            $stats = $service->stats();
            $this->line((string) json_encode([
                'total' => $paginator->total(),
                'counts' => $stats['counts'],
                'items' => $items,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        if ($items === []) {
            $this->info('No QA reports match the current filters.');

            return self::SUCCESS;
        }

        $this->table(
            ['Ref', 'Status', 'Severity', 'Hits', 'Title', 'Component / Route', 'Reporter'],
            array_map(static fn (array $row): array => [
                $row['reference'],
                $row['status'],
                $row['severity'],
                (string) $row['occurrences'],
                mb_strimwidth((string) $row['title'], 0, 44, '…'),
                mb_strimwidth((string) ($row['inertia_component'] ?: $row['page_url']), 0, 32, '…'),
                mb_strimwidth((string) $row['reporter'], 0, 24, '…'),
            ], $items)
        );

        return self::SUCCESS;
    }
}
