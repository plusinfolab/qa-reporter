<?php

namespace SkillBloomer\QaReporter\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use Symfony\Component\HttpFoundation\Response;

/**
 * Restricts triage board, API endpoints, stored screenshots, and log excerpts
 * to authorized developers/testers through the package's own gate.
 */
class EnsureQaTriageAccess
{
    public function __construct(
        private readonly QaAccessGate $gate,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($this->gate->canAccessTriage($request)) {
            return $next($request);
        }

        if ($request->expectsJson() || $request->is('*/api/*') || $request->is('*/mcp')) {
            return response()->json([
                'message' => __('Unauthorized QA triage access.'),
            ], 403);
        }

        return redirect()->route('qa-reporter.login');
    }
}
