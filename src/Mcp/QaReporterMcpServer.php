<?php

namespace PlusInfoLab\QaReporter\Mcp;

use Laravel\Mcp\Server;
use Laravel\Mcp\Server\Attributes\Instructions;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Version;
use PlusInfoLab\QaReporter\Mcp\Prompts\FixQaIssuePrompt;
use PlusInfoLab\QaReporter\Mcp\Prompts\TriageOpenQueuePrompt;
use PlusInfoLab\QaReporter\Mcp\Resources\OpenQaQueueResource;
use PlusInfoLab\QaReporter\Mcp\Tools\ClaimQaIssueTool;
use PlusInfoLab\QaReporter\Mcp\Tools\CommentQaIssueTool;
use PlusInfoLab\QaReporter\Mcp\Tools\GetQaIssueTool;
use PlusInfoLab\QaReporter\Mcp\Tools\ListQaIssuesTool;
use PlusInfoLab\QaReporter\Mcp\Tools\QaStatsTool;
use PlusInfoLab\QaReporter\Mcp\Tools\ReopenQaIssueTool;
use PlusInfoLab\QaReporter\Mcp\Tools\ResolveQaIssueTool;
use PlusInfoLab\QaReporter\Mcp\Tools\SearchQaByFileTool;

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
