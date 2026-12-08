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
#[Description('Claim and start work on an open QA issue (transitions status to in_progress, records assignee/starter, start timestamp, and active git branch).')]
class ClaimQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'started_by' => ['nullable', 'string', 'max:120'],
            'branch' => ['nullable', 'string', 'max:150'],
            'auto_git' => ['nullable', 'boolean'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $git = (bool) ($validated['auto_git'] ?? false) ? $service->detectGitContext() : ['branch' => null, 'commit' => null, 'author' => null];
        $assignee = (string) ($validated['assigned_to'] ?? $validated['started_by'] ?? $git['author'] ?? 'AI Coding Agent');
        $starter = (string) ($validated['started_by'] ?? $assignee);
        $branch = $validated['branch'] ?? $git['branch'];

        $updated = $service->updateReport($report, [
            'status' => QaIssueReport::STATUS_IN_PROGRESS,
            'assigned_to' => $assignee,
            'started_by' => $starter,
            'resolution_branch' => $branch,
            'comment' => $validated['note'] ?? "Started by {$starter}".($branch ? " on branch {$branch}" : '').'.',
        ], $starter, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'claimed',
            'reference' => $updated->reference,
            'issue_status' => $updated->status,
            'assigned_to' => $updated->assigned_to,
            'started_by' => $updated->started_by,
            'started_at' => $updated->started_at?->toIso8601String(),
            'resolution_branch' => $updated->resolution_branch,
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
            'started_by' => $schema->string()->description('Developer or agent starting the task (defaults to assigned_to).'),
            'branch' => $schema->string()->description('Git branch name where the fix is being worked on.'),
            'auto_git' => $schema->boolean()->description('Auto-detect branch and git author from local repository when omitted.'),
            'note' => $schema->string()->description('Optional investigation plan note.'),
        ];
    }
}
