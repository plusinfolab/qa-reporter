<?php

namespace SkillBloomer\QaReporter\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use Symfony\Component\HttpFoundation\Response;

/**
 * Hard-disables all QA Reporter endpoints when disabled or running in production.
 */
class EnsureQaEnabled
{
    public function __construct(
        private readonly QaAccessGate $gate,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        abort_unless($this->gate->isEnabled(), 404);

        return $next($request);
    }
}
