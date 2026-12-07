<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class QaAuthController extends Controller
{
    public function showLogin(Request $request, QaAccessGate $gate): InertiaResponse|RedirectResponse
    {
        if ($gate->canAccessTriage($request)) {
            return redirect()->route('qa-reporter.triage');
        }

        return Inertia::render('qa-reporter/TriageLogin', [
            'hasPasscodeConfigured' => (string) config('qa-reporter.triage_passcode', '') !== '',
            'prefix' => '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/'),
            'appName' => (string) config('qa-reporter.app_name', config('app.name', 'Application')),
            'environment' => app()->environment(),
        ]);
    }

    public function authenticate(Request $request, QaAccessGate $gate): RedirectResponse
    {
        $passcode = (string) $request->input('passcode', '');
        if (! $gate->verifyPasscode($passcode)) {
            return back()->withErrors([
                'passcode' => __('Invalid QA triage passcode.'),
            ]);
        }

        $cookie = cookie(
            name: QaAccessGate::TRIAGE_COOKIE,
            value: $gate->triageCookieValue(),
            minutes: 60 * 24 * 7,
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
        );

        return redirect()->route('qa-reporter.triage')->withCookie($cookie);
    }

    public function logout(): RedirectResponse
    {
        return redirect()
            ->route('qa-reporter.login')
            ->withoutCookie(QaAccessGate::TRIAGE_COOKIE);
    }
}
