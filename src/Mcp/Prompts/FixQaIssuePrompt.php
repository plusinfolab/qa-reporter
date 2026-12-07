<?php

namespace SkillBloomer\QaReporter\Mcp\Prompts;

use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Prompt;
use Laravel\Mcp\Server\Prompts\Argument;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('fix_qa_issue')]
#[Description('Load full reproduction steps, resolved editor source files, SQL/API telemetry, logs, and screenshot instructions to fix a reported QA issue cleanly.')]
class FixQaIssuePrompt extends Prompt
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $markdown = $report->toAgentMarkdown();

        return Response::text(
            "Please claim QA issue `{$report->reference}` using `claim_qa_issue`, inspect the exact editor source files and diagnostics below, implement a clean fix with a regression test, verify tests pass, and then call `resolve_qa_issue` with your commit SHA and resolution notes.\n\n".$markdown
        );
    }

    /**
     * @return array<int, Argument>
     */
    public function arguments(): array
    {
        return [
            new Argument('identifier', 'QA reference or ID (e.g. "QA-0001")', required: true),
        ];
    }
}
