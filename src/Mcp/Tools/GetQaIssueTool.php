<?php

namespace SkillBloomer\QaReporter\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\Storage;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Tool;
use SkillBloomer\QaReporter\Services\QaReportService;

#[Name('get_qa_issue')]
#[Description('Get complete diagnostics for a QA issue (resolved editor file/line paths, user breadcrumbs, backend SQL/exception trace, DOM/React stack, network/console errors, logs, Markdown brief, and optional inline multimodal screenshot).')]
class GetQaIssueTool extends Tool
{
    public function handle(Request $request, QaReportService $service): Response|ResponseFactory
    {
        $validated = $request->validate([
            'identifier' => ['required', 'string', 'max:64'],
            'include_screenshot' => ['nullable', 'boolean'],
        ]);

        $report = $service->findByIdentifier((string) $validated['identifier']);
        $report->load('events');

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        $screenshotAbsPath = null;
        $videoAbsPath = null;
        $imageResponse = null;

        if (! empty($report->screenshot_path) && Storage::disk($disk)->exists($report->screenshot_path)) {
            $screenshotAbsPath = Storage::disk($disk)->path($report->screenshot_path);
            $includeImage = (bool) ($validated['include_screenshot'] ?? true);
            if ($includeImage) {
                $binary = Storage::disk($disk)->get($report->screenshot_path);
                if (is_string($binary) && $binary !== '') {
                    $ext = strtolower(pathinfo($report->screenshot_path, PATHINFO_EXTENSION));
                    $mime = match ($ext) {
                        'jpg', 'jpeg' => 'image/jpeg',
                        'webp' => 'image/webp',
                        default => 'image/png',
                    };
                    $imageResponse = Response::image($binary, $mime);
                }
            }
        }

        if (! empty($report->video_path) && Storage::disk($disk)->exists($report->video_path)) {
            $videoAbsPath = Storage::disk($disk)->path($report->video_path);
        }

        $textResponse = Response::text((string) json_encode([
            'report' => $report,
            'screenshot_file_path' => $screenshotAbsPath,
            'video_file_path' => $videoAbsPath,
            'agent_markdown' => $report->toAgentMarkdown(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        if ($imageResponse !== null) {
            return Response::make([$textResponse, $imageResponse]);
        }

        return $textResponse;
    }

    /**
     * @return array<string, mixed>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            'identifier' => $schema->string()->description('Issue ID or reference code (e.g. "QA-0001" or "12").')->required(),
            'include_screenshot' => $schema->boolean()->description('Attach captured screenshot as inline multimodal image content (defaults to true).'),
        ];
    }
}
