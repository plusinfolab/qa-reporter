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
#[Description('List QA bug reports with filtering by status, severity, category, component, resolution window (e.g. today/24h/ISO date), resolver, sort order, and triage queue counts.')]
class ListQaIssuesTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string', 'max:30'],
            'severity' => ['nullable', 'string', 'max:20'],
            'category' => ['nullable', 'string', 'max:40'],
            'component' => ['nullable', 'string', 'max:120'],
            'resolved_after' => ['nullable', 'string', 'max:40'],
            'created_after' => ['nullable', 'string', 'max:40'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'resolved_by' => ['nullable', 'string', 'max:120'],
            'sort' => ['nullable', 'string', 'in:latest,severity,occurrences,resolved'],
            'search' => ['nullable', 'string', 'max:120'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $paginator = $service->paginate([
            'status' => $validated['status'] ?? 'open',
            'severity' => $validated['severity'] ?? 'all',
            'category' => $validated['category'] ?? 'all',
            'component' => $validated['component'] ?? '',
            'resolved_after' => $validated['resolved_after'] ?? '',
            'created_after' => $validated['created_after'] ?? '',
            'assigned_to' => $validated['assigned_to'] ?? '',
            'resolved_by' => $validated['resolved_by'] ?? '',
            'sort' => $validated['sort'] ?? 'latest',
            'search' => $validated['search'] ?? '',
        ], (int) ($validated['limit'] ?? 20));

        $items = collect($paginator->items())->map(static function ($report): array {
            $src = is_array($report->page_state) ? ($report->page_state['source_context'] ?? []) : [];

            return [
                'id' => $report->id,
                'reference' => $report->reference,
                'status' => $report->status,
                'severity' => $report->severity,
                'category' => $report->category,
                'occurrence_count' => $report->occurrence_count ?? 1,
                'title' => $report->title,
                'page_url' => $report->page_url,
                'route_name' => $report->route_name,
                'inertia_component' => $report->inertia_component,
                'primary_source_file' => $src['matched_component']['file'] ?? $src['frontend_page'] ?? $src['backend_controller']['file'] ?? null,
                'reporter_name' => $report->reporter_name,
                'reporter_email' => $report->reporter_email,
                'reporter_guard' => $report->reporter_guard,
                'assigned_to' => $report->assigned_to,
                'started_by' => $report->started_by,
                'started_at' => $report->started_at?->toIso8601String(),
                'resolved_by' => $report->resolved_by,
                'resolution_branch' => $report->resolution_branch,
                'resolution_commit' => $report->resolution_commit,
                'resolution_pr' => $report->resolution_pr,
                'resolution_notes' => $report->resolution_notes,
                'resolved_at' => $report->resolved_at?->toIso8601String(),
                'reopened_count' => $report->reopened_count ?? 0,
                'created_at' => $report->created_at?->toIso8601String(),
            ];
        })->all();

        $stats = $service->stats();

        return Response::text((string) json_encode([
            'total' => $paginator->total(),
            'counts' => $stats['counts'],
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
            'category' => $schema->string()->description('Filter by category or all.'),
            'component' => $schema->string()->description('Filter by Inertia component substring.'),
            'resolved_after' => $schema->string()->description('Only issues resolved at/after this time (e.g. "today", "yesterday", "24h", "7d", or ISO date).'),
            'created_after' => $schema->string()->description('Only issues created at/after this time (e.g. "today", "24h", "7d", or ISO date).'),
            'assigned_to' => $schema->string()->description('Filter by assignee name.'),
            'resolved_by' => $schema->string()->description('Filter by developer/agent name in resolved_by.'),
            'sort' => $schema->string()->description('Sort order: latest, severity (critical first), occurrences, or resolved (most recently resolved first).'),
            'search' => $schema->string()->description('Search title, reference, URL, component, reporter, resolver, or commit SHA.'),
            'limit' => $schema->integer()->description('Maximum reports to return (1-50).'),
        ];
    }
}
