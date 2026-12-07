<?php

namespace SkillBloomer\QaReporter\Console\Commands;

use Illuminate\Console\Command;
use SkillBloomer\QaReporter\Services\QaReportService;

class QaPromptCommand extends Command
{
    protected $signature = 'qa:prompt
        {identifier : Report ID or reference (e.g. QA-0001)}';

    protected $description = 'Print the clean agent-ready Markdown brief for piping directly into AI tools or clipboard.';

    public function handle(QaReportService $service): int
    {
        $report = $service->findByIdentifier((string) $this->argument('identifier'));
        $this->output->writeln($report->toAgentMarkdown());

        return self::SUCCESS;
    }
}
