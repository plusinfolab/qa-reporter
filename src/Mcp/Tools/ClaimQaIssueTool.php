<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('claim_qa_issue')]
#[Description('Claim an open QA issue so parallel agents or developers know it is actively being fixed (transitions status to in_progress and records assignee).')]
class ClaimQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $assignee = (string) ($validated['assigned_to'] ?? 'AI Coding Agent');

        $updated = $service->updateReport($report, [
            'status' => QaIssueReport::STATUS_IN_PROGRESS,
            'assigned_to' => $assignee,
            'comment' => $validated['note'] ?? "Claimed for investigation by {$assignee}.",
        ], $assignee, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'claimed',
            'reference' => $updated->reference,
            'issue_status' => $updated->status,
            'assigned_to' => $updated->assigned_to,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0001").')->required(),
            'assigned_to' => $schema->string()->description('Developer or agent name claiming the issue.'),
            'note' => $schema->string()->description('Optional investigation plan note.'),
        ];
    }
}
