<?php

namespace SkillBloomer\QaReporter\Mcp\Resources;

use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\MimeType;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Uri;
use Laravel\Mcp\Server\Resource;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('open_qa_queue')]
#[Uri('qa://issues/open')]
#[MimeType('application/json')]
#[Description('Live JSON feed of open QA issues, queue counts, and hotspot components.')]
class OpenQaQueueResource extends Resource
{
    public function handle(QaReportService $service): Response
    {
        $open = $service->paginate(['status' => 'open', 'sort' => 'severity'], 30);

        return Response::text((string) json_encode([
            'stats' => $service->stats(),
            'open_issues' => collect($open->items())->map(static fn ($r): array => [
                'id' => $r->id,
                'reference' => $r->reference,
                'severity' => $r->severity,
                'category' => $r->category,
                'title' => $r->title,
                'inertia_component' => $r->inertia_component,
                'page_url' => $r->page_url,
                'reporter_name' => $r->reporter_name,
                'created_at' => $r->created_at?->toIso8601String(),
            ])->all(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }
}
