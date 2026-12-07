<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\Storage;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('get_qa_issue')]
#[Description('Get complete diagnostic telemetry for a QA bug report (DOM selector, React component stack, network API trace, console errors, Laravel log excerpt, screenshot path, and Markdown agent brief).')]
class GetQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $report->load('events');

        $screenshotAbsPath = null;
        if (! empty($report->screenshot_path)) {
            $disk = (string) config('qa-reporter.storage_disk', 'local');
            if (Storage::disk($disk)->exists($report->screenshot_path)) {
                $screenshotAbsPath = Storage::disk($disk)->path($report->screenshot_path);
            }
        }

        return Response::text((string) json_encode([
            'report' => $report,
            'screenshot_file_path' => $screenshotAbsPath,
            'agent_markdown' => $report->toAgentMarkdown(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0001" or "12").')->required(),
        ];
    }
}
