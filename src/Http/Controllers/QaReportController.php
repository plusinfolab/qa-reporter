<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;
use SkillBloomer\QaReporter\Http\Requests\StoreQaReportRequest;
use SkillBloomer\QaReporter\Http\Requests\UpdateQaReportRequest;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use SkillBloomer\QaReporter\Services\QaReportService;
use Symfony\Component\HttpFoundation\StreamedResponse;

class QaReportController extends Controller
{
    public function __construct(
        private readonly QaReportService $service,
        private readonly QaAccessGate $gate,
    ) {}

    public function store(StoreQaReportRequest $request): JsonResponse
    {
        $report = $this->service->createFromRequest($request, $request->validated());

        return response()->json([
            'status' => 'created',
            'reference' => $report->reference,
            'id' => $report->id,
            'message' => __('Issue :ref captured and queued for developers.', ['ref' => $report->reference]),
        ], 201);
    }

    public function index(Request $request): JsonResponse
    {
        $reports = $this->service->paginate([
            'status' => $request->query('status'),
            'severity' => $request->query('severity'),
            'search' => $request->query('search'),
        ], min(100, max(5, (int) $request->query('per_page', 25))));

        return response()->json($reports);
    }

    public function show(int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->with('events')->findOrFail($reportId);

        return response()->json([
            'report' => $report,
            'screenshot_url' => $report->screenshotUrl(),
            'agent_markdown' => $report->toAgentMarkdown(),
        ]);
    }

    public function update(UpdateQaReportRequest $request, int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $actor = $this->gate->resolveReporter($request);
        $actorName = $actor['name'] ?? $actor['email'] ?? 'QA Developer';
        $actorType = $actor['guard'] ?? ($this->gate->hasValidApiToken($request) ? 'agent_api' : 'triage_session');

        $updated = $this->service->updateReport($report, $request->validated(), $actorName, $actorType);
        $updated->load('events');

        return response()->json([
            'status' => 'updated',
            'report' => $updated,
            'screenshot_url' => $updated->screenshotUrl(),
            'agent_markdown' => $updated->toAgentMarkdown(),
        ]);
    }

    public function prompt(int $reportId): Response
    {
        $report = QaIssueReport::query()->findOrFail($reportId);

        return response($report->toAgentMarkdown(), 200, [
            'Content-Type' => 'text/markdown; charset=UTF-8',
        ]);
    }

    public function screenshot(int $reportId): StreamedResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        abort_if(empty($report->screenshot_path), 404);

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        abort_unless(Storage::disk($disk)->exists($report->screenshot_path), 404);

        return Storage::disk($disk)->response($report->screenshot_path);
    }
}
