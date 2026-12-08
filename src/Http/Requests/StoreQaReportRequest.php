<?php

namespace SkillBloomer\QaReporter\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class StoreQaReportRequest extends FormRequest
{
    public function authorize(): bool
    {
        return app(QaAccessGate::class)->canSubmitReport($this);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'min:3', 'max:255'],
            'description' => ['nullable', 'string', 'max:10000'],
            'severity' => ['nullable', 'string', Rule::in(QaIssueReport::SEVERITIES)],
            'category' => ['nullable', 'string', Rule::in(QaIssueReport::CATEGORIES)],
            'page_url' => ['required', 'string', 'max:1024'],
            'route_name' => ['nullable', 'string', 'max:255'],
            'inertia_component' => ['nullable', 'string', 'max:255'],
            'request_id' => ['nullable', 'string', 'max:64'],
            'reporter_name' => ['nullable', 'string', 'max:120'],
            'reporter_email' => ['nullable', 'email', 'max:180'],
            'device_context' => ['nullable', 'array'],
            'element_context' => ['nullable', 'array'],
            'page_state' => ['nullable', 'array'],
            'console_errors' => ['nullable', 'array', 'max:60'],
            'network_calls' => ['nullable', 'array', 'max:60'],
            'include_telemetry' => ['nullable', 'boolean'],
            'screenshot_data_url' => ['nullable', 'string', 'max:8000000'],
            'video_data_url' => ['nullable', 'string', 'max:24000000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'title.required' => __('Please enter a short summary of the problem.'),
            'title.min' => __('Please enter at least 3 characters for the summary.'),
            'page_url.required' => __('Page URL is required.'),
        ];
    }
}
