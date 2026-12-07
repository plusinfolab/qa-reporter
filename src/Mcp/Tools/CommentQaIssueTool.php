<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('comment_qa_issue')]
#[Description('Append a comment, root-cause hypothesis, or verification request to a QA issue timeline.')]
class CommentQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'comment' => ['required', 'string', 'min:2', 'max:3000'],
            'author' => ['nullable', 'string', 'max:120'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $author = (string) ($validated['author'] ?? 'AI Coding Agent');

        $event = $service->addComment($report, (string) $validated['comment'], $author, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'commented',
            'reference' => $report->reference,
            'event_id' => $event->id,
            'author' => $event->actor_name,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0001").')->required(),
            'comment' => $schema->string()->description('Comment text or root-cause analysis note.')->required(),
            'author' => $schema->string()->description('Developer or agent display name.'),
        ];
    }
}
