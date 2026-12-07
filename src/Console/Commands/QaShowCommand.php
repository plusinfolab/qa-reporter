<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaShowCommand extends Command
{
    protected $signature = 'qa:show
        {identifier : Report ID or reference (e.g. QA-0001)}
        {--ide : Include clickable IDE deep links for matched source files}
        {--json : Output full payload as JSON}';

    protected $description = 'Inspect full diagnostics, telemetry, logs, and agent prompt for a QA report.';

    public function handle(QaReportService $service): int
    {
        $report = $service->findByIdentifier((string) $this->argument('identifier'));
        $report->load('events');

        if ($this->option('json')) {
            $this->line((string) json_encode([
                'report' => $report,
                'screenshot_url' => $report->screenshotUrl(),
                'video_url' => $report->videoUrl(),
                'agent_markdown' => $report->toAgentMarkdown(),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $this->line($report->toAgentMarkdown());

        if ($this->option('ide')) {
            $src = is_array($report->page_state) ? ($report->page_state['source_context'] ?? []) : [];
            $matchedFile = $src['matched_component']['file'] ?? $src['frontend_page'] ?? null;
            $matchedLine = isset($src['matched_component']['line']) ? (int) $src['matched_component']['line'] : null;
            $ctrlFile = $src['backend_controller']['file'] ?? null;
            $ctrlLine = isset($src['backend_controller']['start_line']) ? (int) $src['backend_controller']['start_line'] : null;

            $this->newLine();
            $this->info('IDE Links:');
            if ($matchedFile) {
                $this->line('  Frontend: '.QaIssueReport::ideLink($matchedFile, $matchedLine));
            }
            if ($ctrlFile) {
                $this->line('  Backend:  '.QaIssueReport::ideLink($ctrlFile, $ctrlLine));
            }
        }

        return self::SUCCESS;
    }
}
