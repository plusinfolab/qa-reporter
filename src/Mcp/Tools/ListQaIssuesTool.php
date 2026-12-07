<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('list_qa_issues')]
#[Description('List QA bug reports submitted via the staging/dev reporter, filterable by status, severity, or search text.')]
class ListQaIssuesTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string', 'max:30'],
            'severity' => ['nullable', 'string', 'max:20'],
            'search' => ['nullable', 'string', 'max:120'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $paginator = $service->paginate([
            'status' => $validated['status'] ?? 'open',
            'severity' => $validated['severity'] ?? 'all',
            'search' => $validated['search'] ?? '',
        ], (int) ($validated['limit'] ?? 20));

        $items = collect($paginator->items())->map(static fn ($report): array => [
            'id' => $report->id,
            'reference' => $report->reference,
            'status' => $report->status,
            'severity' => $report->severity,
            'category' => $report->category,
            'title' => $report->title,
            'page_url' => $report->page_url,
            'route_name' => $report->route_name,
            'inertia_component' => $report->inertia_component,
            'reporter_name' => $report->reporter_name,
            'reporter_email' => $report->reporter_email,
            'reporter_guard' => $report->reporter_guard,
            'created_at' => $report->created_at?->toIso8601String(),
        ])->all();

        return Response::text((string) json_encode([
            'total' => $paginator->total(),
            'items' => $items,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'status' => $schema->string()->description('Filter by status: open, in_progress, resolved, verified, wont_fix, or all (defaults to open).'),
            'severity' => $schema->string()->description('Filter by severity: critical, high, medium, low, or all.'),
            'search' => $schema->string()->description('Search title, reference, URL, component, or reporter.'),
            'limit' => $schema->integer()->description('Maximum reports to return (1-50).'),
        ];
    }
}
