<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Routing\Controller;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaTriageController extends Controller
{
    public function __construct(
        private readonly QaReportService $service,
        private readonly QaAccessGate $gate,
    ) {}

    public function index(Request $request): Response
    {
        $filters = [
            'status' => (string) $request->query('status', 'open'),
            'severity' => (string) $request->query('severity', 'all'),
            'search' => (string) $request->query('search', ''),
        ];

        $reports = $this->service->paginate($filters, 20);

        $counts = [
            'all' => QaIssueReport::query()->count(),
            'open' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_OPEN)->count(),
            'in_progress' => QaIssueReport::query()->where('status', QaIssueReport::STATUS_IN_PROGRESS)->count(),
            'resolved' => QaIssueReport::query()->whereIn('status', [QaIssueReport::STATUS_RESOLVED, QaIssueReport::STATUS_VERIFIED])->count(),
        ];

        $selected = null;
        $selectedId = $request->query('issue');
        if ($selectedId !== null && $selectedId !== '') {
            $selected = QaIssueReport::query()->with('events')->find((int) $selectedId);
        }
        if ($selected === null) {
            $first = $reports->first();
            $selected = $first instanceof QaIssueReport ? $first->load('events') : null;
        }

        return response()->view('qa-reporter::triage', [
            'reports' => $reports,
            'counts' => $counts,
            'filters' => $filters,
            'selected' => $selected,
            'selectedPrompt' => $selected?->toAgentMarkdown() ?? '',
            'prefix' => '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/'),
            'actor' => $this->gate->resolveReporter($request),
            'environment' => app()->environment(),
            'statuses' => QaIssueReport::STATUSES,
            'severities' => QaIssueReport::SEVERITIES,
        ]);
    }
}
