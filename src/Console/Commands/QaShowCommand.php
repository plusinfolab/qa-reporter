<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaShowCommand extends Command
{
    protected $signature = 'qa:show
        {identifier : Report ID or reference (e.g. QA-0001)}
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
                'agent_markdown' => $report->toAgentMarkdown(),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $this->line($report->toAgentMarkdown());

        return self::SUCCESS;
    }
}
