<?php

namespace SkillBloomer\QaReporter\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class UpdateQaSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return app(QaAccessGate::class)->canAccessTriage($this);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'editor' => ['sometimes', 'required', 'string', Rule::in(['vscode', 'cursor', 'phpstorm', 'zed'])],
            'prune_after_days' => ['sometimes', 'required', 'integer', 'min:1', 'max:365'],
            'auto_prune_schedule' => ['sometimes', 'required', 'boolean'],
            'deduplicate_window_minutes' => ['sometimes', 'required', 'integer', 'min:0', 'max:10080'],
            'capture_sql_telemetry' => ['sometimes', 'required', 'boolean'],
            'watchdog_enabled' => ['sometimes', 'required', 'boolean'],
            'watchdog_slow_ms' => ['sometimes', 'required', 'integer', 'min:50', 'max:10000'],
            'watchdog_n_plus_one_threshold' => ['sometimes', 'required', 'integer', 'min:2', 'max:100'],
            'webhook_url' => ['nullable', 'string', 'max:500', 'url'],
        ];
    }
}
