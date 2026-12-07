<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use SkillBloomer\QaReporter\Models\QaIssueEvent;
use SkillBloomer\QaReporter\Models\QaIssueReport;

/**
 * Shared business service for creating, querying, updating, and resolving
 * QA issue reports across HTTP controllers, Artisan CLI, and MCP tools.
 */
class QaReportService
{
    public function __construct(
        private readonly QaAccessGate $gate,
        private readonly DeviceContextResolver $deviceResolver,
        private readonly PayloadRedactor $redactor,
        private readonly LaravelLogExcerptService $logExtractor,
        private readonly SourceLocationResolver $sourceResolver,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function createFromRequest(Request $request, array $data): QaIssueReport
    {
        $reporter = $this->gate->resolveReporter($request);
        $device = $this->deviceResolver->resolve($request, (array) ($data['device_context'] ?? []));

        $networkCalls = $this->redactor->redactArray((array) ($data['network_calls'] ?? []));
        $requestIds = [];
        foreach ($networkCalls as $call) {
            if (is_array($call) && ! empty($call['request_id']) && is_string($call['request_id'])) {
                $requestIds[] = $call['request_id'];
            }
        }

        $primaryRequestId = ! empty($data['request_id'])
            ? (string) $data['request_id']
            : ($requestIds !== [] ? (string) end($requestIds) : ($request->attributes->get('qa_request_id') ?: null));

        $screenshotPath = $this->storeScreenshot((string) ($data['screenshot_data_url'] ?? ''));

        $reporterName = $reporter['name'] ?? (! empty($data['reporter_name']) ? (string) $data['reporter_name'] : 'Guest Reporter');
        $reporterEmail = $reporter['email'] ?? (! empty($data['reporter_email']) ? (string) $data['reporter_email'] : null);

        $elementContext = $this->redactor->redactArray((array) ($data['element_context'] ?? []));
        $pageState = $this->redactor->redactArray((array) ($data['page_state'] ?? []));
        $sourceContext = $this->sourceResolver->resolve(
            (string) $data['page_url'],
            isset($data['route_name']) ? (string) $data['route_name'] : null,
            isset($data['inertia_component']) ? (string) $data['inertia_component'] : null,
            $elementContext,
        );
        $pageState['source_context'] = $sourceContext;

        $report = QaIssueReport::query()->create([
            'title' => trim((string) $data['title']),
            'description' => isset($data['description']) ? trim((string) $data['description']) : null,
            'severity' => (string) ($data['severity'] ?? 'medium'),
            'status' => QaIssueReport::STATUS_OPEN,
            'category' => (string) ($data['category'] ?? 'bug'),
            'environment' => app()->environment(),
            'page_url' => (string) $data['page_url'],
            'route_name' => $data['route_name'] ?? null,
            'inertia_component' => $data['inertia_component'] ?? null,
            'request_id' => $primaryRequestId,
            'reporter_guard' => $reporter['guard'] ?? 'guest',
            'reporter_user_id' => $reporter['id'] ?? null,
            'reporter_name' => $reporterName,
            'reporter_email' => $reporterEmail,
            'reporter_role' => $reporter['role'] ?? 'guest',
            'effective_owner_id' => $reporter['effective_owner_id'] ?? null,
            'reporter_ip' => $device['ip'],
            'device_summary' => $device['summary'],
            'device_context' => $device['context'],
            'element_context' => $elementContext,
            'page_state' => $pageState,
            'console_errors' => $this->redactor->redactArray((array) ($data['console_errors'] ?? [])),
            'network_calls' => $networkCalls,
            'server_log_excerpt' => $this->logExtractor->capture($primaryRequestId, $requestIds),
            'screenshot_path' => $screenshotPath,
        ]);

        QaIssueEvent::query()->create([
            'qa_issue_report_id' => $report->id,
            'event_type' => 'reported',
            'actor_name' => $report->reporter_name,
            'actor_type' => $report->reporter_guard,
            'note' => 'Reported on '.$report->page_url,
            'meta' => [
                'severity' => $report->severity,
                'category' => $report->category,
                'has_screenshot' => $screenshotPath !== null,
            ],
        ]);

        return $report;
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(array $filters = [], int $perPage = 25): LengthAwarePaginator
    {
        $status = (string) ($filters['status'] ?? '');
        $severity = (string) ($filters['severity'] ?? '');
        $category = (string) ($filters['category'] ?? '');
        $search = trim((string) ($filters['search'] ?? ''));

        return QaIssueReport::query()
            ->status($status)
            ->when($severity !== '' && $severity !== 'all', fn ($q) => $q->where('severity', $severity))
            ->when($category !== '' && $category !== 'all', fn ($q) => $q->where('category', $category))
            ->when($search !== '', function ($q) use ($search): void {
                $like = '%'.$search.'%';
                $q->where(function ($inner) use ($like): void {
                    $inner->where('reference', 'like', $like)
                        ->orWhere('title', 'like', $like)
                        ->orWhere('page_url', 'like', $like)
                        ->orWhere('inertia_component', 'like', $like)
                        ->orWhere('reporter_name', 'like', $like)
                        ->orWhere('reporter_email', 'like', $like);
                });
            })
            ->latest('id')
            ->paginate($perPage)
            ->withQueryString();
    }

    public function findByIdentifier(string $identifier): QaIssueReport
    {
        $trimmed = trim($identifier);
        if (ctype_digit($trimmed)) {
            return QaIssueReport::query()->findOrFail((int) $trimmed);
        }

        return QaIssueReport::query()
            ->where('reference', strtoupper($trimmed))
            ->firstOrFail();
    }

    /**
     * @param  array<string, mixed>  $updates
     */
    public function updateReport(
        QaIssueReport $report,
        array $updates,
        string $actorName = 'Developer',
        string $actorType = 'triage',
    ): QaIssueReport {
        $oldStatus = $report->status;
        $newStatus = isset($updates['status']) ? (string) $updates['status'] : $oldStatus;

        $payload = [];
        foreach (['status', 'severity', 'assigned_to', 'resolved_by', 'resolution_commit', 'resolution_notes'] as $field) {
            if (array_key_exists($field, $updates) && $updates[$field] !== null) {
                $payload[$field] = $updates[$field];
            }
        }

        $isResolving = in_array($newStatus, [QaIssueReport::STATUS_RESOLVED, QaIssueReport::STATUS_VERIFIED], true);
        if ($isResolving && $report->resolved_at === null) {
            $payload['resolved_at'] = now();
            if (empty($payload['resolved_by']) && empty($report->resolved_by)) {
                $payload['resolved_by'] = $actorName;
            }
        } elseif (! $isResolving && array_key_exists('status', $updates) && $newStatus === QaIssueReport::STATUS_OPEN) {
            $payload['resolved_at'] = null;
        }

        if ($payload !== []) {
            $report->fill($payload);
            $report->save();
        }

        $note = trim((string) ($updates['comment'] ?? $updates['resolution_notes'] ?? ''));
        $eventType = $oldStatus !== $newStatus ? 'status_changed' : 'note_added';

        QaIssueEvent::query()->create([
            'qa_issue_report_id' => $report->id,
            'event_type' => $eventType,
            'actor_name' => $actorName,
            'actor_type' => $actorType,
            'note' => $note !== '' ? $note : ($oldStatus !== $newStatus ? "Status updated from {$oldStatus} to {$newStatus}." : 'Updated issue metadata.'),
            'meta' => array_filter([
                'from_status' => $oldStatus !== $newStatus ? $oldStatus : null,
                'to_status' => $oldStatus !== $newStatus ? $newStatus : null,
                'assigned_to' => $updates['assigned_to'] ?? null,
                'resolution_commit' => $updates['resolution_commit'] ?? null,
            ], static fn (mixed $v): bool => $v !== null && $v !== ''),
        ]);

        return $report->fresh(['events']) ?? $report;
    }

    private function storeScreenshot(string $dataUrl): ?string
    {
        if ($dataUrl === '') {
            return null;
        }

        if (preg_match('/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+\/=\r\n]+)$/', $dataUrl, $matches) !== 1) {
            return null;
        }

        $extension = $matches[1] === 'jpeg' ? 'jpg' : $matches[1];
        $binary = base64_decode($matches[2], true);
        if ($binary === false || $binary === '') {
            return null;
        }

        $maxBytes = max(256, (int) config('qa-reporter.max_screenshot_kb', 4096)) * 1024;
        if (strlen($binary) > $maxBytes) {
            return null;
        }

        $dir = trim((string) config('qa-reporter.screenshot_directory', 'qa-reporter/screenshots'), '/');
        $path = $dir.'/'.date('Y-m').'/'.Str::uuid().'.'.$extension;
        $disk = (string) config('qa-reporter.storage_disk', 'local');

        Storage::disk($disk)->put($path, $binary);

        return $path;
    }
}
