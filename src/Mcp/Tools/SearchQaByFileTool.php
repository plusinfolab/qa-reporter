<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('search_qa_by_file')]
#[Description('Find QA bug reports referencing a specific editor file path, React component name, or controller (e.g. "OverviewTab.tsx" or "AnalyticsController").')]
class SearchQaByFileTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'file' => ['required', 'string', 'min:2', 'max:180'],
            'status' => ['nullable', 'string', 'max:30'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $reports = $service->findByFile(
            (string) $validated['file'],
            $validated['status'] ?? 'all',
            (int) ($validated['limit'] ?? 20),
        );

        $items = $reports->map(static fn ($report): array => [
            'id' => $report->id,
            'reference' => $report->reference,
            'status' => $report->status,
            'severity' => $report->severity,
            'title' => $report->title,
            'inertia_component' => $report->inertia_component,
            'source_context' => is_array($report->page_state) ? ($report->page_state['source_context'] ?? null) : null,
            'created_at' => $report->created_at?->toIso8601String(),
        ])->all();

        return Response::text((string) json_encode([
            'file_query' => $validated['file'],
            'total' => count($items),
            'items' => $items,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'file' => $schema->string()->description('File name, path fragment, or controller name (e.g. "OverviewTab.tsx").')->required(),
            'status' => $schema->string()->description('Filter by status: open, in_progress, resolved, verified, or all.'),
            'limit' => $schema->integer()->description('Maximum matches to return (1-50).'),
        ];
    }
}
