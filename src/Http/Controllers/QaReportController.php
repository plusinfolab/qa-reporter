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
        $clientCookie = $this->gate->encodeClientOwnedReportCookie($request, $report->id);

        return response()->json([
            'status' => 'created',
            'reference' => $report->reference,
            'id' => $report->id,
            'occurrence_count' => $report->occurrence_count ?? 1,
            'message' => __('Issue :ref captured and queued for developers.', ['ref' => $report->reference]),
        ], 201)->withCookie($clientCookie);
    }

    public function myReports(Request $request): JsonResponse
    {
        abort_unless($this->gate->canSubmitReport($request), 403);

        $reporter = $this->gate->resolveReporter($request);
        $cookieIds = $this->gate->clientOwnedReportIds($request);

        if ($reporter === null && $cookieIds === []) {
            return response()->json(['items' => []]);
        }

        $query = QaIssueReport::query()->latest('id')->limit(30);
        if ($reporter !== null && $reporter['id']) {
            $query->where(function ($q) use ($reporter, $cookieIds): void {
                $q->where(function ($userQ) use ($reporter): void {
                    $userQ->where('reporter_guard', $reporter['guard'])
                        ->where('reporter_user_id', $reporter['id']);
                });
                if ($cookieIds !== []) {
                    $q->orWhereIn('id', $cookieIds);
                }
            });
        } else {
            $query->whereIn('id', $cookieIds);
        }

        $items = $query->get()->map(static fn (QaIssueReport $r): array => [
            'id' => $r->id,
            'reference' => $r->reference,
            'title' => $r->title,
            'status' => $r->status,
            'severity' => $r->severity,
            'category' => $r->category,
            'page_url' => $r->page_url,
            'resolution_notes' => $r->resolution_notes,
            'resolved_by' => $r->resolved_by,
            'resolved_at' => $r->resolved_at?->toIso8601String(),
            'created_at' => $r->created_at?->toIso8601String(),
        ])->values()->all();

        return response()->json(['items' => $items]);
    }

    public function verifyOwnReport(Request $request, int $reportId): JsonResponse
    {
        abort_unless($this->gate->canSubmitReport($request), 403);

        $report = QaIssueReport::query()->findOrFail($reportId);
        $reporter = $this->gate->resolveReporter($request);
        $cookieIds = $this->gate->clientOwnedReportIds($request);

        $ownsViaUser = $reporter !== null
            && $reporter['id']
            && $report->reporter_guard === $reporter['guard']
            && (int) $report->reporter_user_id === (int) $reporter['id'];
        $ownsViaCookie = in_array($report->id, $cookieIds, true);

        abort_unless($ownsViaUser || $ownsViaCookie || $this->gate->canAccessTriage($request), 403);

        $validated = $request->validate([
            'action' => ['required', 'string', 'in:verify,reopen'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $targetStatus = $validated['action'] === 'verify'
            ? QaIssueReport::STATUS_VERIFIED
            : QaIssueReport::STATUS_OPEN;

        $actorName = $reporter['name'] ?? $reporter['email'] ?? $report->reporter_name ?? 'Reporter';
        $actorType = $reporter['guard'] ?? 'client_tester';

        $updated = $this->service->updateReport($report, [
            'status' => $targetStatus,
            'comment' => $validated['note'] ?? ($targetStatus === QaIssueReport::STATUS_VERIFIED ? 'Reporter verified fix works.' : 'Reporter re-opened issue after re-test.'),
        ], $actorName, $actorType);

        return response()->json([
            'status' => 'updated',
            'report' => [
                'id' => $updated->id,
                'reference' => $updated->reference,
                'status' => $updated->status,
            ],
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $reports = $this->service->paginate([
            'status' => $request->query('status'),
            'severity' => $request->query('severity'),
            'category' => $request->query('category'),
            'component' => $request->query('component'),
            'assigned_to' => $request->query('assigned_to'),
            'resolved_by' => $request->query('resolved_by'),
            'resolved_after' => $request->query('resolved_after'),
            'created_after' => $request->query('created_after'),
            'sort' => $request->query('sort', 'latest'),
            'search' => $request->query('search'),
        ], min(100, max(5, (int) $request->query('per_page', 25))));

        return response()->json($reports);
    }

    public function stats(): JsonResponse
    {
        return response()->json($this->service->stats());
    }

    public function show(int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->with('events')->findOrFail($reportId);

        return response()->json([
            'report' => $report,
            'screenshot_url' => $report->screenshotUrl(),
            'video_url' => $report->videoUrl(),
            'agent_markdown' => $report->toAgentMarkdown(),
        ]);
    }

    public function update(UpdateQaReportRequest $request, int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $validated = $request->validated();
        $actor = $this->gate->resolveReporter($request);
        $actorOverride = ! empty($validated['actor_name']) && is_string($validated['actor_name']) ? trim($validated['actor_name']) : null;
        $actorName = $actorOverride ?? $actor['name'] ?? $actor['email'] ?? 'QA Developer';
        $actorType = $actor['guard'] ?? ($this->gate->hasValidApiToken($request) ? 'agent_api' : 'triage_session');

        $updated = $this->service->updateReport($report, $validated, $actorName, $actorType);
        $updated->load('events');

        return response()->json([
            'status' => 'updated',
            'report' => $updated,
            'screenshot_url' => $updated->screenshotUrl(),
            'video_url' => $updated->videoUrl(),
            'agent_markdown' => $updated->toAgentMarkdown(),
        ]);
    }

    public function reopen(Request $request, int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $validated = $request->validate([
            'status' => ['nullable', 'string', 'in:open,in_progress'],
            'note' => ['nullable', 'string', 'max:3000'],
            'reopened_by' => ['nullable', 'string', 'max:120'],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'resolution_branch' => ['nullable', 'string', 'max:150'],
        ]);

        $actor = $this->gate->resolveReporter($request);
        $actorName = trim((string) ($validated['reopened_by'] ?? '')) ?: ($actor['name'] ?? $actor['email'] ?? 'QA Developer');
        $actorType = $actor['guard'] ?? ($this->gate->hasValidApiToken($request) ? 'agent_api' : 'triage_session');

        $updated = $this->service->updateReport($report, [
            'status' => $validated['status'] ?? QaIssueReport::STATUS_OPEN,
            'reopen' => true,
            'assigned_to' => $validated['assigned_to'] ?? null,
            'resolution_branch' => $validated['resolution_branch'] ?? null,
            'comment' => $validated['note'] ?? null,
        ], $actorName, $actorType);
        $updated->load('events');

        return response()->json([
            'status' => 'reopened',
            'report' => $updated,
            'screenshot_url' => $updated->screenshotUrl(),
            'video_url' => $updated->videoUrl(),
            'agent_markdown' => $updated->toAgentMarkdown(),
        ]);
    }

    public function destroy(int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $reference = $report->reference;
        $this->service->deleteReport($report);

        return response()->json([
            'status' => 'deleted',
            'reference' => $reference,
            'counts' => $this->service->stats()['counts'],
        ]);
    }

    public function comment(Request $request, int $reportId): JsonResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $validated = $request->validate([
            'comment' => ['required', 'string', 'min:2', 'max:3000'],
            'author' => ['nullable', 'string', 'max:120'],
        ]);

        $actor = $this->gate->resolveReporter($request);
        $authorOverride = ! empty($validated['author']) && is_string($validated['author']) ? trim($validated['author']) : null;
        $actorName = $authorOverride ?? $actor['name'] ?? $actor['email'] ?? 'QA Developer';
        $actorType = $actor['guard'] ?? ($this->gate->hasValidApiToken($request) ? 'agent_api' : 'triage_session');

        $event = $this->service->addComment($report, $validated['comment'], $actorName, $actorType);
        $report->load('events');

        return response()->json([
            'status' => 'commented',
            'event' => $event,
            'events' => $report->events,
        ], 201);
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

    public function targetScreenshot(int $reportId, int $index): StreamedResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        $targets = is_array($report->element_context) ? ($report->element_context['targets'] ?? null) : null;
        $path = is_array($targets) && is_array($targets[$index] ?? null) ? ($targets[$index]['screenshot_path'] ?? null) : null;
        abort_if(! is_string($path) || $path === '', 404);

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        abort_unless(Storage::disk($disk)->exists($path), 404);

        return Storage::disk($disk)->response($path);
    }

    public function video(int $reportId): StreamedResponse
    {
        $report = QaIssueReport::query()->findOrFail($reportId);
        abort_if(empty($report->video_path), 404);

        $disk = (string) config('qa-reporter.storage_disk', 'local');
        abort_unless(Storage::disk($disk)->exists($report->video_path), 404);

        return Storage::disk($disk)->response($report->video_path);
    }
}
