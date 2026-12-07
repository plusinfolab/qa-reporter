<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Enable QA Reporter
    |--------------------------------------------------------------------------
    | Active only in allowed non-production environments (local, staging) unless
    | QA_REPORTER_ENABLED is explicitly set. Production stays hard-disabled
    | unless QA_REPORTER_ALLOW_PRODUCTION=true is explicitly set as well.
    */
    'enabled' => env('QA_REPORTER_ENABLED'),

    'environments' => array_values(array_filter(array_map(
        static fn (string $value): string => trim($value),
        explode(',', (string) env('QA_REPORTER_ENVIRONMENTS', 'local,staging'))
    ))),

    'allow_in_production' => (bool) env('QA_REPORTER_ALLOW_PRODUCTION', false),

    /*
    |--------------------------------------------------------------------------
    | Routing & Storage
    |--------------------------------------------------------------------------
    */
    'route_prefix' => trim((string) env('QA_REPORTER_PREFIX', '_qa'), '/'),

    'storage_disk' => env('QA_REPORTER_DISK', 'local'),

    'screenshot_directory' => 'qa-reporter/screenshots',

    'video_directory' => 'qa-reporter/videos',

    'app_name' => env('QA_REPORTER_APP_NAME', env('APP_NAME', 'Application')),

    /*
    |--------------------------------------------------------------------------
    | UI Driver ('auto', 'package', or 'inertia')
    |--------------------------------------------------------------------------
    | 'auto' uses prebuilt package assets automatically on any Laravel app
    | (Blade, Livewire, Vue, or Inertia) and seamlessly delegates to host
    | Inertia only if the host app registers 'qa-reporter/TriageConsole'.
    */
    'ui_driver' => env('QA_REPORTER_UI_DRIVER', 'auto'),

    'editor' => env('QA_REPORTER_EDITOR', 'vscode'),

    'log_excerpt_lines' => (int) env('QA_REPORTER_LOG_LINES', 60),

    'capture_sql_telemetry' => (bool) env('QA_REPORTER_CAPTURE_SQL', true),

    'deduplicate_window_minutes' => (int) env('QA_REPORTER_DEDUP_MINUTES', 0),

    'prune_after_days' => (int) env('QA_REPORTER_PRUNE_DAYS', 30),

    'auto_prune_schedule' => (bool) env('QA_REPORTER_AUTO_PRUNE', true),

    /*
    |--------------------------------------------------------------------------
    | Opt-In Performance Watchdog (Disabled by default)
    |--------------------------------------------------------------------------
    */
    'watchdog_enabled' => (bool) env('QA_REPORTER_WATCHDOG', false),

    'watchdog_slow_ms' => (int) env('QA_REPORTER_WATCHDOG_SLOW_MS', 250),

    'watchdog_n_plus_one_threshold' => (int) env('QA_REPORTER_WATCHDOG_N1', 5),

    'webhook_url' => env('QA_REPORTER_WEBHOOK_URL', ''),

    'webhook_events' => ['created', 'resolved'],

    /*
    |--------------------------------------------------------------------------
    | Reporting & Triage Access Gate (Package-Managed Auth)
    |--------------------------------------------------------------------------
    | 'public_submission': when true on enabled envs, any visitor (clients,
    | QA testers, guests, signed-in users) can submit reports from any page,
    | while the triage board, screenshots, and backend logs remain locked.
    |
    | Triage access succeeds when:
    | - Running in local environment (when allow_local_triage = true), OR
    | - Valid QA triage passcode session cookie (via /_qa/login), OR
    | - Valid Bearer token matching api_token (for MCP / external agents), OR
    | - Authenticated user on an allowed guard or triage_emails allowlist.
    */
    'public_submission' => (bool) env('QA_REPORTER_PUBLIC_SUBMISSION', true),

    'allow_local_triage' => (bool) env('QA_REPORTER_ALLOW_LOCAL_TRIAGE', true),

    'triage_passcode' => env('QA_REPORTER_TRIAGE_PASSCODE', ''),

    'api_token' => env('QA_REPORTER_API_TOKEN', ''),

    'triage_guards' => array_values(array_filter(array_map(
        static fn (string $value): string => trim($value),
        explode(',', (string) env('QA_REPORTER_TRIAGE_GUARDS', 'admin'))
    ))),

    'identity_guards' => env('QA_REPORTER_IDENTITY_GUARDS') !== null
        ? array_values(array_filter(array_map(
            static fn (string $value): string => trim($value),
            explode(',', (string) env('QA_REPORTER_IDENTITY_GUARDS', ''))
        )))
        : null,

    'triage_emails' => array_values(array_filter(array_map(
        static fn (string $value): string => strtolower(trim($value)),
        explode(',', (string) env('QA_REPORTER_TRIAGE_EMAILS', ''))
    ))),

    /*
    |--------------------------------------------------------------------------
    | Rate Limiting & Retention
    |--------------------------------------------------------------------------
    */
    'submit_per_minute' => (int) env('QA_REPORTER_SUBMIT_RATE', 15),

    'max_screenshot_kb' => (int) env('QA_REPORTER_MAX_SCREENSHOT_KB', 4096),

    'max_video_kb' => (int) env('QA_REPORTER_MAX_VIDEO_KB', 12288),

    'sensitive_keys' => [
        'password',
        'password_confirmation',
        'current_password',
        'token',
        'access_token',
        'refresh_token',
        'api_key',
        'secret',
        'authorization',
        'cookie',
        'set-cookie',
        'x-csrf-token',
        'x-xsrf-token',
        'client_secret',
        'stripe_secret',
        'razorpay_signature',
        'cvv',
        'card_number',
        'otp',
    ],
];
