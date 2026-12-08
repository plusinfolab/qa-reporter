<?php

namespace SkillBloomer\QaReporter\Http\Middleware;

use Closure;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Http\Request;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use Symfony\Component\HttpFoundation\Response;

/**
 * Skips CSRF validation for external automated clients authenticating via a
 * valid static Bearer / X-QA-Token API secret, while keeping full CSRF
 * protection enabled for browser session-authenticated requests.
 */
class EnsureQaCsrfExceptApiToken
{
    public function __construct(
        private readonly QaAccessGate $gate,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($this->gate->hasValidApiToken($request)) {
            return $next($request);
        }

        return app(ValidateCsrfToken::class)->handle($request, $next);
    }
}
