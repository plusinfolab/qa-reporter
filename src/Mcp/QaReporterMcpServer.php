<?php

namespace SkillBloomer\QaReporter\Mcp;

use Laravel\Mcp\Server;
use Laravel\Mcp\Server\Attributes\Instructions;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Version;
use SkillBloomer\QaReporter\Mcp\Tools\GetQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\ListQaIssuesTool;
use SkillBloomer\QaReporter\Mcp\Tools\ResolveQaIssueTool;

#[Name('QA Reporter')]
#[Version('1.0.0')]
#[Instructions('Self-hosted QA & bug triage MCP server providing full browser DOM/React selector context, console/network failures, correlated Laravel logs, screenshots, and resolution accountability.')]
class QaReporterMcpServer extends Server
{
    /**
     * @var array<int, class-string>
     */
    protected array $tools = [
        ListQaIssuesTool::class,
        GetQaIssueTool::class,
        ResolveQaIssueTool::class,
    ];
}
