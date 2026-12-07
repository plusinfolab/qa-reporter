<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Self-contained access gate and reporter identity resolver for the QA package.
 * Ensures zero exposure in production while allowing frictionless reporting on
 * staging/local and locking down triage diagnostics independently.
 */
class QaAccessGate
{
    public const TRIAGE_COOKIE = 'qa_reporter_session';

    public const CLIENT_COOKIE = 'qa_reporter_client_refs';

    /**
     * Whether the QA Reporter widget and capture endpoints are active.
     */
    public function isEnabled(): bool
    {
        if (app()->isProduction() && ! config('qa-reporter.allow_in_production', false)) {
            return false;
        }

        $explicit = config('qa-reporter.enabled');
        if ($explicit !== null && $explicit !== '') {
            return filter_var($explicit, FILTER_VALIDATE_BOOLEAN);
        }

        $allowedEnvs = (array) config('qa-reporter.environments', ['local', 'staging']);

        return app()->environment($allowedEnvs);
    }

    /**
     * Whether the current HTTP request may submit a bug report from any page.
     */
    public function canSubmitReport(Request $request): bool
    {
        if (! $this->isEnabled()) {
            return false;
        }

        if (config('qa-reporter.public_submission', true)) {
            return true;
        }

        return $this->canAccessTriage($request) || $this->resolveReporter($request) !== null;
    }

    /**
     * Whether the current request is authorized to access the triage board,
     * stored screenshots, backend log excerpts, and issue resolution endpoints.
     */
    public function canAccessTriage(Request $request): bool
    {
        if (! $this->isEnabled()) {
            return false;
        }

        if ($this->hasValidApiToken($request)) {
            return true;
        }

        if ($this->hasValidTriageCookie($request)) {
            return true;
        }

        if (app()->isLocal() && config('qa-reporter.allow_local_triage', true)) {
            return true;
        }

        foreach ((array) config('qa-reporter.triage_guards', ['admin']) as $guard) {
            if (! is_string($guard) || ! config("auth.guards.{$guard}")) {
                continue;
            }
            try {
                if (Auth::guard($guard)->check()) {
                    return true;
                }
            } catch (\Throwable) {
                continue;
            }
        }

        $allowlisted = array_map(
            static fn (mixed $email): string => strtolower((string) $email),
            (array) config('qa-reporter.triage_emails', [])
        );

        if ($allowlisted !== []) {
            $reporter = $this->resolveReporter($request);
            $email = strtolower((string) ($reporter['email'] ?? ''));
            if ($email !== '' && in_array($email, $allowlisted, true)) {
                return true;
            }
        }

        return false;
    }

    public function hasValidApiToken(Request $request): bool
    {
        $configured = (string) config('qa-reporter.api_token', '');
        if ($configured === '') {
            return false;
        }

        $bearer = (string) ($request->bearerToken() ?? $request->header('X-QA-Token', ''));

        return $bearer !== '' && hash_equals($configured, $bearer);
    }

    public function hasValidTriageCookie(Request $request): bool
    {
        $passcode = (string) config('qa-reporter.triage_passcode', '');
        if ($passcode === '') {
            return false;
        }

        $cookie = (string) $request->cookie(self::TRIAGE_COOKIE, '');
        if ($cookie === '') {
            return false;
        }

        return hash_equals($this->triageCookieValue($passcode), $cookie);
    }

    public function triageCookieValue(?string $passcode = null): string
    {
        $secret = $passcode ?? (string) config('qa-reporter.triage_passcode', '');

        return hash_hmac('sha256', 'qa-triage:'.$secret, (string) config('app.key', 'qa-fallback'));
    }

    public function verifyPasscode(string $candidate): bool
    {
        $configured = (string) config('qa-reporter.triage_passcode', '');

        return $configured !== '' && hash_equals($configured, $candidate);
    }

    /**
     * Resolve the active authenticated user across configured or session-backed Laravel guards.
     *
     * @return array{guard: string, id: int|null, name: string|null, email: string|null, role: string|null, effective_owner_id: int|null}|null
     */
    public function resolveReporter(?Request $request = null): ?array
    {
        $configuredGuards = config('qa-reporter.identity_guards');
        if (is_array($configuredGuards) && $configuredGuards !== []) {
            $guards = $configuredGuards;
        } else {
            // Dynamically discover session guards in any Laravel app, checking custom guards (admin/instructor) before 'web'.
            $sessionGuards = [];
            foreach ((array) config('auth.guards', []) as $name => $def) {
                if (is_array($def) && ($def['driver'] ?? null) === 'session' && $name !== 'web') {
                    $sessionGuards[] = (string) $name;
                }
            }
            if (config('auth.guards.web')) {
                $sessionGuards[] = 'web';
            }
            $guards = $sessionGuards;
        }

        foreach ($guards as $guardName) {
            if (! is_string($guardName) || ! config("auth.guards.{$guardName}")) {
                continue;
            }

            try {
                $user = Auth::guard($guardName)->user();
            } catch (\Throwable) {
                continue;
            }
            if (! $user instanceof Authenticatable) {
                continue;
            }

            $role = $guardName;
            if (isset($user->team_role) && is_string($user->team_role) && $user->team_role !== '') {
                $role = $guardName.' (team: '.$user->team_role.')';
            } elseif (isset($user->role) && is_string($user->role) && $user->role !== '') {
                $role = $user->role;
            }

            $effectiveOwnerId = null;
            if (method_exists($user, 'getEffectiveInstructorId')) {
                $effectiveOwnerId = (int) $user->getEffectiveInstructorId();
            } elseif (isset($user->parent_instructor_id) && $user->parent_instructor_id) {
                $effectiveOwnerId = (int) $user->parent_instructor_id;
            }

            return [
                'guard' => $guardName,
                'id' => is_numeric($user->getAuthIdentifier()) ? (int) $user->getAuthIdentifier() : null,
                'name' => isset($user->name) ? (string) $user->name : null,
                'email' => isset($user->email) ? (string) $user->email : null,
                'role' => $role,
                'effective_owner_id' => $effectiveOwnerId,
            ];
        }

        return null;
    }

    /**
     * Minimal prop payload shared with the Inertia frontend so production pages
     * receive only {enabled: false}.
     *
     * @return array<string, mixed>
     */
    public function inertiaSharedProps(Request $request): array
    {
        if (! $this->isEnabled()) {
            return ['enabled' => false];
        }

        $prefix = '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        $reporter = $this->resolveReporter($request);

        return [
            'enabled' => true,
            'appName' => (string) config('qa-reporter.app_name', config('app.name', 'Application')),
            'editor' => (string) (app(QaSettingsService::class)->get()['editor'] ?: config('qa-reporter.editor', 'vscode')),
            'submitUrl' => $prefix.'/reports',
            'csrfUrl' => $prefix.'/csrf',
            'myReportsUrl' => $prefix.'/my-reports',
            'triageUrl' => $prefix,
            'canAccessTriage' => $this->canAccessTriage($request),
            'environment' => app()->environment(),
            'reporter' => $reporter ? [
                'name' => $reporter['name'],
                'email' => $reporter['email'],
                'guard' => $reporter['guard'],
                'role' => $reporter['role'],
            ] : null,
        ];
    }

    /**
     * Extract verified own-report IDs from the signed guest reporter cookie.
     *
     * @return list<int>
     */
    public function clientOwnedReportIds(Request $request): array
    {
        $raw = (string) $request->cookie(self::CLIENT_COOKIE, '');
        if (! str_contains($raw, '.')) {
            return [];
        }

        [$payload, $sig] = explode('.', $raw, 2);
        $expected = hash_hmac('sha256', $payload, (string) config('app.key', 'qa-fallback'));
        if (! hash_equals($expected, $sig)) {
            return [];
        }

        $decoded = json_decode((string) base64_decode($payload, true), true);
        if (! is_array($decoded)) {
            return [];
        }

        return array_values(array_unique(array_filter(array_map('intval', $decoded), static fn (int $id): bool => $id > 0)));
    }

    public function encodeClientOwnedReportCookie(Request $request, int $newReportId): Cookie
    {
        $ids = $this->clientOwnedReportIds($request);
        if (! in_array($newReportId, $ids, true)) {
            $ids[] = $newReportId;
        }
        $ids = array_slice($ids, -25);

        $payload = base64_encode((string) json_encode($ids));
        $sig = hash_hmac('sha256', $payload, (string) config('app.key', 'qa-fallback'));

        return cookie(
            name: self::CLIENT_COOKIE,
            value: $payload.'.'.$sig,
            minutes: 60 * 24 * 30,
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
        );
    }
}
