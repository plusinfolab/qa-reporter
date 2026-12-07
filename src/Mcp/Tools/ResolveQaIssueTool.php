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
#[Description('Update a QA issue status (e.g. in_progress, resolved, wont_fix), record the fix commit hash and notes, and log accountability in the audit timeline.')]
class ResolveQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'status' => ['nullable', 'string', Rule::in(QaIssueReport::STATUSES)],
            'resolution_notes' => ['nullable', 'string', 'max:5000'],
            'resolution_commit' => ['nullable', 'string', 'max:100'],
            'resolved_by' => ['nullable', 'string', 'max:120'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $actor = (string) ($validated['resolved_by'] ?? 'AI Coding Agent');

        $updated = $service->updateReport($report, [
            'status' => $validated['status'] ?? QaIssueReport::STATUS_RESOLVED,
            'resolution_notes' => $validated['resolution_notes'] ?? null,
            'resolution_commit' => $validated['resolution_commit'] ?? null,
            'resolved_by' => $actor,
            'assigned_to' => $validated['assigned_to'] ?? null,
        ], $actor, 'mcp_agent');

        return Response::text((string) json_encode([
            'status' => 'updated',
            'reference' => $updated->reference,
            'issue_status' => $updated->status,
            'resolved_by' => $updated->resolved_by,
            'resolution_commit' => $updated->resolution_commit,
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
            'resolution_commit' => $schema->string()->description('Git commit SHA or PR number for traceability.'),
            'resolved_by' => $schema->string()->description('Developer or agent name resolving the issue.'),
            'assigned_to' => $schema->string()->description('Optional assignee name.'),
        ];
    }
}
