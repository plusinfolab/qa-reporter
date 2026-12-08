<?php

namespace SkillBloomer\QaReporter\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use SkillBloomer\QaReporter\Models\QaIssueReport;
use SkillBloomer\QaReporter\Services\QaAccessGate;

class UpdateQaReportRequest extends FormRequest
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
            'status' => ['nullable', 'string', Rule::in(QaIssueReport::STATUSES)],
            'severity' => ['nullable', 'string', Rule::in(QaIssueReport::SEVERITIES)],
            'assigned_to' => ['nullable', 'string', 'max:120'],
            'started_by' => ['nullable', 'string', 'max:120'],
            'started_at' => ['nullable', 'date'],
            'resolved_by' => ['nullable', 'string', 'max:120'],
            'resolution_commit' => ['nullable', 'string', 'max:100'],
            'resolution_branch' => ['nullable', 'string', 'max:150'],
            'resolution_pr' => ['nullable', 'string', 'max:100'],
            'resolution_notes' => ['nullable', 'string', 'max:5000'],
            'comment' => ['nullable', 'string', 'max:3000'],
            'reopen' => ['nullable', 'boolean'],
            'actor_name' => ['nullable', 'string', 'max:120'],
        ];
    }
}
