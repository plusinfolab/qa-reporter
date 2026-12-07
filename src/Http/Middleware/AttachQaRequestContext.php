<?php

namespace SkillBloomer\QaReporter\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use Symfony\Component\HttpFoundation\Response;

/**
 * Stamps every response when QA Reporter is enabled with an X-Request-Id header
 * and adds it to Laravel's logger context so client-side network failures can
 * be traced straight to server log lines.
 */
class AttachQaRequestContext
{
    public function __construct(
        private readonly QaAccessGate $gate,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (! $this->gate->isEnabled()) {
            return $next($request);
        }

        $requestId = (string) ($request->headers->get('X-Request-Id') ?: Str::uuid());
        $request->attributes->set('qa_request_id', $requestId);
        Log::withContext(['request_id' => $requestId]);

        $response = $next($request);
        $response->headers->set('X-Request-Id', $requestId);

        return $response;
    }
}
