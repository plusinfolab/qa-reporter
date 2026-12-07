<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Support\Facades\Http;
use SkillBloomer\QaReporter\Models\QaIssueReport;

/**
 * Optional webhook notifier for Slack, Lark, Discord, or custom HTTP integrations.
 * Never throws or blocks normal bug capture if an external endpoint is unreachable.
 */
class QaWebhookNotifier
{
    public function __construct(
        private readonly QaSettingsService $settings,
    ) {}

    public function notify(string $event, QaIssueReport $report): void
    {
        $url = trim((string) ($this->settings->get()['webhook_url'] ?: config('qa-reporter.webhook_url', '')));
        if ($url === '') {
            return;
        }

        $enabledEvents = (array) config('qa-reporter.webhook_events', ['created', 'resolved']);
        if (! in_array($event, $enabledEvents, true)) {
            return;
        }

        $prefix = '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        $triageUrl = url($prefix.'?issue='.$report->id);
        $appName = (string) config('qa-reporter.app_name', config('app.name', 'Application'));

        $emoji = match ($event) {
            'resolved' => '[RESOLVED]',
            default => strtoupper($report->severity) === 'CRITICAL' ? '[CRITICAL BUG]' : '[QA REPORT]',
        };

        $headline = "{$emoji} [{$appName}] {$report->reference}: {$report->title}";
        $details = implode("\n", array_filter([
            "Status: {$report->status} | Severity: {$report->severity} | Category: {$report->category}",
            'Reporter: '.($report->reporter_name ?: 'Guest').($report->reporter_guard ? " ({$report->reporter_guard})" : ''),
            'URL: '.$report->page_url,
            $report->inertia_component ? 'Component: '.$report->inertia_component : null,
            $report->resolved_by ? 'Resolved by: '.$report->resolved_by : null,
            "Open in QA Board: {$triageUrl}",
        ]));

        // Compatible with generic webhooks, Slack (`text`), Discord (`content`), and Lark (`msg_type` + `content.text`).
        $payload = [
            'event' => $event,
            'reference' => $report->reference,
            'report_id' => $report->id,
            'severity' => $report->severity,
            'status' => $report->status,
            'triage_url' => $triageUrl,
            'text' => $headline."\n".$details,
            'msg_type' => 'text',
            'content' => ['text' => $headline."\n".$details],
        ];

        try {
            Http::timeout(2)->asJson()->post($url, $payload);
        } catch (\Throwable) {
            // Never disrupt QA report submission or resolution if webhook host fails.
        }
    }
}
