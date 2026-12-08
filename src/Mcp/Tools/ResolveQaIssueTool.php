<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('resolve_qa_issue')]
#[Description('Update a QA issue status (resolved, verified, in_progress, wont_fix), record who fixed it, git branch, commit SHA, PR reference, and resolution notes.')]
class ResolveQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'status' => ['nullable', 'string', Rule::in(QaIssueReport::STATUSES)],
            'resolution_notes' => ['nullable', 'string', 'max:5000'],
            'resolution_commit' => ['nullable', 'string', 'max:100'],
            'resolution_branch' => ['nullable', 'string', 'max:150'],
            'resolution_pr' => ['nullable', 'string', 'max:100'],
            'auto_git_commit' => ['nullable', 'boolean'],
            'auto_git' => ['nullable', 'boolean'],
            'resolved_by' => ['nullable', 'string', 'max:120'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $useAutoGit = (bool) ($validated['auto_git'] ?? $validated['auto_git_commit'] ?? false);
        $git = $useAutoGit ? $service->detectGitContext() : ['branch' => null, 'commit' => null, 'author' => null];

        $actor = (string) ($validated['resolved_by'] ?? $git['author'] ?? 'AI Coding Agent');
        $commit = ! empty($validated['resolution_commit']) ? $validated['resolution_commit'] : $git['commit'];
        $branch = ! empty($validated['resolution_branch']) ? $validated['resolution_branch'] : $git['branch'];

        $updated = $service->updateReport($report, [
            'status' => $validated['status'] ?? QaIssueReport::STATUS_RESOLVED,
            'resolution_notes' => $validated['resolution_notes'] ?? null,
            'resolution_commit' => $commit,
            'resolution_branch' => $branch,
            'resolution_pr' => $validated['resolution_pr'] ?? null,
            'resolved_by' => $actor,
            'assigned_to' => $validated['assigned_to'] ?? null,
        ], $actor, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'updated',
            'reference' => $updated->reference,
            'issue_status' => $updated->status,
            'assigned_to' => $updated->assigned_to,
            'started_by' => $updated->started_by,
            'resolved_by' => $updated->resolved_by,
            'resolution_branch' => $updated->resolution_branch,
            'resolution_commit' => $updated->resolution_commit,
            'resolution_pr' => $updated->resolution_pr,
            'resolved_at' => $updated->resolved_at?->toIso8601String(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0001").')->required(),
            'status' => $schema->string()->description('New status: in_progress, resolved, verified, wont_fix, or open (defaults to resolved).'),
            'resolution_notes' => $schema->string()->description('Summary of root cause and fix applied.'),
            'resolution_branch' => $schema->string()->description('Git branch name where the fix lives.'),
            'resolution_commit' => $schema->string()->description('Git commit SHA for traceability.'),
            'resolution_pr' => $schema->string()->description('Pull Request number or URL (e.g. "PR #2268").'),
            'auto_git' => $schema->boolean()->description('Automatically stamp current git branch, HEAD short SHA, and git user.name when omitted.'),
            'auto_git_commit' => $schema->boolean()->description('Alias for auto_git.'),
            'resolved_by' => $schema->string()->description('Developer or agent name resolving the issue.'),
            'assigned_to' => $schema->string()->description('Optional assignee name.'),
        ];
    }
}
