<?php

namespace SkillBloomer\QaReporter\Http\Middleware;

use Closure;
use Illuminate\Foundation\Vite;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use SkillBloomer\QaReporter\Http\Controllers\QaAssetController;
use SkillBloomer\QaReporter\Services\LaravelRequestProfiler;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use Symfony\Component\HttpFoundation\Response;

/**
 * Stamps every response when QA Reporter is enabled with an X-Request-Id header
 * and automatically injects the standalone QA Reporter widget on any non-Inertia
 * HTML response (Blade views, 404/403/500 error pages, fallback templates).
 */
class AttachQaRequestContext
{
    public function __construct(
        private readonly QaAccessGate $gate,
        private readonly LaravelRequestProfiler $profiler,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (! $this->gate->isEnabled()) {
            return $next($request);
        }

        $requestId = (string) ($request->headers->get('X-Request-Id') ?: Str::uuid());
        $request->attributes->set('qa_request_id', $requestId);
        Log::withContext(['request_id' => $requestId]);

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        $shouldProfile = ! $request->is($prefix, $prefix.'/*');
        if ($shouldProfile) {
            $this->profiler->beginRequest($requestId);
        }

        $response = $next($request);
        $response->headers->set('X-Request-Id', $requestId);

        if ($shouldProfile) {
            $this->profiler->flushRequest($requestId);
        }

        $this->injectStandaloneWidgetIfNeeded($request, $response);

        return $response;
    }

    private function injectStandaloneWidgetIfNeeded(Request $request, Response $response): void
    {
        if (! $this->gate->canSubmitReport($request)) {
            return;
        }

        if ($request->header('X-Inertia') || $request->expectsJson()) {
            return;
        }

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        if ($request->is($prefix, $prefix.'/*')) {
            return;
        }

        $contentType = strtolower((string) $response->headers->get('Content-Type', ''));
        if (! str_contains($contentType, 'text/html')) {
            return;
        }

        $content = $response->getContent();
        if (! is_string($content) || $content === '') {
            return;
        }

        if (str_contains($content, 'qa-reporter-standalone-root') || str_contains($content, 'data-page=')) {
            return;
        }

        $bodyClosePos = strripos($content, '</body>');
        if ($bodyClosePos === false) {
            return;
        }

        $viteTags = $this->renderStandaloneViteTags();
        if ($viteTags === '') {
            return;
        }

        $payload = array_merge($this->gate->inertiaSharedProps($request), [
            'pageStatus' => $response->getStatusCode(),
            'pageTitle' => null,
        ]);

        $encoded = htmlspecialchars(
            json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}',
            ENT_QUOTES,
            'UTF-8',
        );

        $mountMarkup = "\n".'<div id="qa-reporter-standalone-root" data-qa-reporter-ignore="true" data-qa-config="'.$encoded.'"></div>'."\n".$viteTags."\n";

        $response->setContent(
            substr($content, 0, $bodyClosePos).$mountMarkup.substr($content, $bodyClosePos),
        );
    }

    private function renderStandaloneViteTags(): string
    {
        $driver = (string) config('qa-reporter.ui_driver', 'auto');
        if ($driver !== 'package' && app()->bound(Vite::class)) {
            try {
                $html = app(Vite::class)(['packages/qa-reporter/resources/js/standalone.tsx'])->toHtml();
                if ($html !== '') {
                    return $html;
                }
            } catch (\Throwable) {
                // Fall back to self-contained prebuilt package assets on external apps (e.g. Sanchara).
            }
        }

        return QaAssetController::renderEntryTags('resources/js/standalone.tsx');
    }
}
