<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\File;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use SkillBloomer\QaReporter\Http\Requests\UpdateQaSettingsRequest;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use SkillBloomer\QaReporter\Services\QaReportService;
use SkillBloomer\QaReporter\Services\QaSettingsService;

class QaTriageController extends Controller
{
    public function __construct(
        private readonly QaReportService $service,
        private readonly QaAccessGate $gate,
        private readonly QaSettingsService $settings,
    ) {}

    public function index(Request $request): InertiaResponse|View
    {
        $counts = [
            'all' => QaIssueReport::query()->count(),
            'open' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_OPEN)->count(),
            'in_progress' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_IN_PROGRESS)->count(),
            'resolved' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_RESOLVED)->count(),
            'verified' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_VERIFIED)->count(),
            'wont_fix' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_WONT_FIX)->count(),
            'critical_open' => QaIssueReport::query()
                ->whereIn('status', [QaIssueReport::STATUS_OPEN, QaIssueReport::STATUS_IN_PROGRESS])
                ->whereIn('severity', ['critical', 'high'])
                ->count(),
        ];

        $defaultStatus = ($counts['open'] === 0 && $counts['all'] > 0) ? 'all' : 'open';

        $filters = [
            'status' => (string) $request->query('status', $defaultStatus),
            'severity' => (string) $request->query('severity', 'all'),
            'search' => (string) $request->query('search', ''),
        ];

        $reports = $this->service->paginate($filters, 20);

        $selected = null;
        $selectedId = $request->query('issue');
        if ($selectedId !== null && $selectedId !== '') {
            $selected = QaIssueReport::query()->with('events')->find((int) $selectedId);
        }
        if ($selected === null) {
            $first = $reports->first();
            $selected = $first instanceof QaIssueReport ? $first->load('events') : null;
        }

        $appName = (string) config('qa-reporter.app_name', config('app.name', 'Application'));
        $runtimeSettings = $this->settings->get();
        $prefix = '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        $props = [
            'reports' => $reports,
            'counts' => $counts,
            'filters' => $filters,
            'selected' => $selected ? [
                'report' => $selected,
                'screenshot_url' => $selected->screenshotUrl(),
                'video_url' => $selected->videoUrl(),
                'agent_markdown' => $selected->toAgentMarkdown(),
            ] : null,
            'prefix' => $prefix,
            'appName' => $appName,
            'editor' => (string) $runtimeSettings['editor'],
            'actor' => $this->gate->resolveReporter($request),
            'environment' => app()->environment(),
            'statuses' => QaIssueReport::STATUSES,
            'severities' => QaIssueReport::SEVERITIES,
            'settings' => $runtimeSettings,
            'health' => $this->settings->healthChecks(),
            'onboarding' => $this->settings->onboardingSnippets($prefix),
        ];

        if ($this->shouldUseHostInertia()) {
            return Inertia::render('qa-reporter/TriageConsole', $props);
        }

        return view('qa-reporter::triage', [
            'appName' => $appName,
            'props' => $props,
            'assetTags' => QaAssetController::renderEntryTags('resources/js/console-standalone.tsx'),
        ]);
    }

    public function settings(): JsonResponse
    {
        $prefix = '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/');

        return response()->json([
            'settings' => $this->settings->get(),
            'health' => $this->settings->healthChecks(),
            'onboarding' => $this->settings->onboardingSnippets($prefix),
        ]);
    }

    public function updateSettings(UpdateQaSettingsRequest $request): JsonResponse
    {
        $saved = $this->settings->save($request->validated());

        return response()->json([
            'status' => 'updated',
            'settings' => $saved,
            'health' => $this->settings->healthChecks(),
        ]);
    }

    public function prune(Request $request): JsonResponse
    {
        $days = max(1, min(365, (int) ($request->input('days') ?? $this->settings->get()['prune_after_days'])));
        $deleted = $this->service->pruneClosedReports($days);

        return response()->json([
            'status' => 'pruned',
            'deleted' => $deleted,
            'counts' => $this->service->stats()['counts'],
        ]);
    }

    public static function shouldUseHostInertia(): bool
    {
        $driver = (string) config('qa-reporter.ui_driver', 'auto');
        if ($driver === 'package') {
            return false;
        }
        if (! class_exists(Inertia::class)) {
            return false;
        }
        if ($driver === 'inertia') {
            return true;
        }

        foreach (['resources/js/inertia.tsx', 'resources/js/app.tsx'] as $entryFile) {
            $path = base_path($entryFile);
            if (File::isFile($path) && str_contains(File::get($path), 'qa-reporter/TriageConsole')) {
                return true;
            }
        }

        return false;
    }
}
