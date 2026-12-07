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
        $imageResponses = [];
        $attachedPaths = [];
        $includeImage = (bool) ($validated['include_screenshot'] ?? true);

        $readImageResponse = static function (string $relPath) use ($disk): ?Response {
            if (! Storage::disk($disk)->exists($relPath)) {
                return null;
            }
            $binary = Storage::disk($disk)->get($relPath);
            if (! is_string($binary) || $binary === '') {
                return null;
            }
            $ext = strtolower(pathinfo($relPath, PATHINFO_EXTENSION));
            $mime = match ($ext) {
                'jpg', 'jpeg' => 'image/jpeg',
                'webp' => 'image/webp',
                default => 'image/png',
            };

            return Response::image($binary, $mime);
        };

        if (! empty($report->screenshot_path) && Storage::disk($disk)->exists($report->screenshot_path)) {
            $screenshotAbsPath = Storage::disk($disk)->path($report->screenshot_path);
            if ($includeImage) {
                $img = $readImageResponse($report->screenshot_path);
                if ($img !== null) {
                    $imageResponses[] = $img;
                    $attachedPaths[$report->screenshot_path] = true;
                }
            }
        }

        $targetScreenshots = [];
        if (is_array($report->element_context) && is_array($report->element_context['targets'] ?? null)) {
            foreach ($report->element_context['targets'] as $idx => $targetItem) {
                if (! is_array($targetItem) || empty($targetItem['screenshot_path'])) {
                    continue;
                }
                $rel = (string) $targetItem['screenshot_path'];
                if (! Storage::disk($disk)->exists($rel)) {
                    continue;
                }
                $targetScreenshots[] = [
                    'target_index' => $idx + 1,
                    'note' => $targetItem['note'] ?? null,
                    'file_path' => Storage::disk($disk)->path($rel),
                ];
                if ($includeImage && ! isset($attachedPaths[$rel]) && count($imageResponses) < 5) {
                    $img = $readImageResponse($rel);
                    if ($img !== null) {
                        $imageResponses[] = $img;
                        $attachedPaths[$rel] = true;
                    }
                }
            }
        }

        if (! empty($report->video_path) && Storage::disk($disk)->exists($report->video_path)) {
            $videoAbsPath = Storage::disk($disk)->path($report->video_path);
        }

        $textResponse = Response::text((string) json_encode([
            'report' => $report,
            'screenshot_file_path' => $screenshotAbsPath,
            'target_screenshots' => $targetScreenshots,
            'video_file_path' => $videoAbsPath,
            'agent_markdown' => $report->toAgentMarkdown(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        if ($imageResponses !== []) {
            return Response::make(array_merge([$textResponse], $imageResponses));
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
