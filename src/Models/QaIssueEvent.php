<?php

namespace SkillBloomer\QaReporter\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QaIssueEvent extends Model
{
    protected $table = 'qa_issue_events';

    protected $fillable = [
        'qa_issue_report_id',
        'event_type',
        'actor_name',
        'actor_type',
        'note',
        'meta',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'meta' => 'array',
        ];
    }

    public function report(): BelongsTo
    {
        return $this->belongsTo(QaIssueReport::class, 'qa_issue_report_id');
    }
}
