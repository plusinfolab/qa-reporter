<?php

namespace SkillBloomer\QaReporter\Mcp\Prompts;

use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Prompt;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('triage_open_queue')]
#[Description('Prioritize and summarize active open/in-progress QA issues sorted by severity and hotspot components.')]
class TriageOpenQueuePrompt extends Prompt
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $stats = $service->stats();
        $open = $service->paginate(['status' => 'open', 'sort' => 'severity'], 15);

        $lines = [
            'Review the open QA backlog below, group duplicate or related root causes by file/component, identify the top blocker to fix first, and claim/resolve issues in order:',
            '',
            '```json',
            (string) json_encode([
                'stats' => $stats,
                'top_open' => collect($open->items())->map(static fn ($r): array => [
                    'reference' => $r->reference,
                    'severity' => $r->severity,
                    'category' => $r->category,
                    'occurrences' => $r->occurrence_count ?? 1,
                    'title' => $r->title,
                    'component' => $r->inertia_component,
                    'url' => $r->page_url,
                ])->all(),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES),
            '```',
        ];

        return Response::text(implode("\n", $lines));
    }
}
