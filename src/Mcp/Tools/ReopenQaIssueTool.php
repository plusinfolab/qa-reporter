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

#[Name('reopen_qa_issue')]
#[Description('Reopen a resolved, verified, or wont_fix QA issue back to open or in_progress, increment reopen count, preserve previous resolution history, and log who reopened it.')]
class ReopenQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'status' => ['nullable', 'string', 'in:open,in_progress'],
            'reopened_by' => ['nullable', 'string', 'max:120'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'branch' => ['nullable', 'string', 'max:150'],
            'note' => ['nullable', 'string', 'max:3000'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $actor = trim((string) ($validated['reopened_by'] ?? '')) ?: 'AI Coding Agent';

        $updated = $service->updateReport($report, [
            'status' => $validated['status'] ?? QaIssueReport::STATUS_OPEN,
            'reopen' => true,
            'assigned_to' => $validated['assigned_to'] ?? null,
            'resolution_branch' => $validated['branch'] ?? null,
            'comment' => $validated['note'] ?? "Reopened by {$actor}.",
        ], $actor, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'reopened',
            'reference' => $updated->reference,
            'issue_status' => $updated->status,
            'reopened_count' => $updated->reopened_count ?? 0,
            'last_reopened_at' => $updated->last_reopened_at?->toIso8601String(),
            'assigned_to' => $updated->assigned_to,
            'resolution_branch' => $updated->resolution_branch,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0005").')->required(),
            'status' => $schema->string()->description('Target status when reopening: open (default) or in_progress.'),
            'reopened_by' => $schema->string()->description('Developer, QA tester, or agent name reopening the issue.'),
            'assigned_to' => $schema->string()->description('Optional developer/agent to reassign.'),
            'branch' => $schema->string()->description('Optional git branch where the follow-up fix will happen.'),
            'note' => $schema->string()->description('Reason why the issue is being reopened.'),
        ];
    }
}
