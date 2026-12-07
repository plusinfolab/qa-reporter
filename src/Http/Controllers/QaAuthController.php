<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class QaAuthController extends Controller
{
    public function showLogin(Request $request, QaAccessGate $gate): InertiaResponse|RedirectResponse|View
    {
        if ($gate->canAccessTriage($request)) {
            return redirect()->route('qa-reporter.triage');
        }

        $appName = (string) config('qa-reporter.app_name', config('app.name', 'Application'));
        $props = [
            'hasPasscodeConfigured' => (string) config('qa-reporter.triage_passcode', '') !== '',
            'prefix' => '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/'),
            'appName' => $appName,
            'environment' => app()->environment(),
        ];

        if (QaTriageController::shouldUseHostInertia()) {
            return Inertia::render('qa-reporter/TriageLogin', $props);
        }

        return view('qa-reporter::login', [
            'appName' => $appName,
            'props' => $props,
            'assetTags' => QaAssetController::renderEntryTags('resources/js/login-standalone.tsx'),
        ]);
    }

    public function authenticate(Request $request, QaAccessGate $gate): RedirectResponse|JsonResponse
    {
        $passcode = (string) $request->input('passcode', '');
        if (! $gate->verifyPasscode($passcode)) {
            $message = __('Invalid QA triage passcode.');
            if ($request->expectsJson()) {
                return response()->json([
                    'message' => $message,
                    'errors' => ['passcode' => [$message]],
                ], 422);
            }

            return back()->withErrors([
                'passcode' => $message,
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

        if ($request->expectsJson()) {
            return response()->json([
                'status' => 'authenticated',
                'redirect' => route('qa-reporter.triage'),
            ])->withCookie($cookie);
        }

        return redirect()->route('qa-reporter.triage')->withCookie($cookie);
    }

    public function logout(Request $request): RedirectResponse|JsonResponse
    {
        if ($request->expectsJson()) {
            return response()->json([
                'status' => 'logged_out',
                'redirect' => route('qa-reporter.login'),
            ])->withoutCookie(QaAccessGate::TRIAGE_COOKIE);
        }

        return redirect()
            ->route('qa-reporter.login')
            ->withoutCookie(QaAccessGate::TRIAGE_COOKIE);
    }
}
