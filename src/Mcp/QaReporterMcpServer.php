<?php

namespace SkillBloomer\QaReporter\Mcp;

use Laravel\Mcp\Server;
use Laravel\Mcp\Server\Attributes\Instructions;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Version;
use SkillBloomer\QaReporter\Mcp\Prompts\FixQaIssuePrompt;
use SkillBloomer\QaReporter\Mcp\Prompts\TriageOpenQueuePrompt;
use SkillBloomer\QaReporter\Mcp\Resources\OpenQaQueueResource;
use SkillBloomer\QaReporter\Mcp\Tools\ClaimQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\CommentQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\GetQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\ListQaIssuesTool;
use SkillBloomer\QaReporter\Mcp\Tools\QaStatsTool;
use SkillBloomer\QaReporter\Mcp\Tools\ReopenQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\ResolveQaIssueTool;
use SkillBloomer\QaReporter\Mcp\Tools\SearchQaByFileTool;

#[Name('QA Reporter')]
#[Version('2.0.0')]
#[Instructions('Self-hosted QA & AI-triage MCP server providing full browser screenshots, user action breadcrumbs, resolved editor file/line paths, DOM/React stack, SQL/exception telemetry, Laravel logs, and full accountability workflows.')]
class QaReporterMcpServer extends Server
{
    /**
     * @var array<int, class-string>
     */
    protected array $tools = [
        QaStatsTool::class,
        ListQaIssuesTool::class,
        SearchQaByFileTool::class,
        GetQaIssueTool::class,
        ClaimQaIssueTool::class,
        CommentQaIssueTool::class,
        ResolveQaIssueTool::class,
        ReopenQaIssueTool::class,
    ];

    /**
     * @var array<int, class-string>
     */
    protected array $prompts = [
        FixQaIssuePrompt::class,
        TriageOpenQueuePrompt::class,
    ];

    /**
     * @var array<int, class-string>
     */
    protected array $resources = [
        OpenQaQueueResource::class,
    ];
}
