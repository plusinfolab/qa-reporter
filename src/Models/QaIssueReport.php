<?php

namespace SkillBloomer\QaReporter\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class QaIssueReport extends Model
{
    public const STATUS_OPEN = 'open';

    public const STATUS_IN_PROGRESS = 'in_progress';

    public const STATUS_RESOLVED = 'resolved';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_WONT_FIX = 'wont_fix';

    public const STATUSES = [
        self::STATUS_OPEN,
        self::STATUS_IN_PROGRESS,
        self::STATUS_RESOLVED,
        self::STATUS_VERIFIED,
        self::STATUS_WONT_FIX,
    ];

    public const SEVERITIES = ['critical', 'high', 'medium', 'low'];

    public const CATEGORIES = ['bug', 'ui', 'api', 'performance', 'copy', 'security', 'other'];

    protected $table = 'qa_issue_reports';

    protected $fillable = [
        'reference',
        'title',
        'description',
        'severity',
        'status',
        'category',
        'fingerprint',
        'occurrence_count',
        'environment',
        'page_url',
        'route_name',
        'inertia_component',
        'request_id',
        'reporter_guard',
        'reporter_user_id',
        'reporter_name',
        'reporter_email',
        'reporter_role',
        'effective_owner_id',
        'reporter_ip',
        'device_summary',
        'device_context',
        'element_context',
        'page_state',
        'console_errors',
        'network_calls',
        'server_log_excerpt',
        'screenshot_path',
        'video_path',
        'assigned_to',
        'resolved_by',
        'resolution_commit',
        'resolution_notes',
        'resolved_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'reporter_user_id' => 'integer',
            'effective_owner_id' => 'integer',
            'occurrence_count' => 'integer',
            'device_context' => 'array',
            'element_context' => 'array',
            'page_state' => 'array',
            'console_errors' => 'array',
            'network_calls' => 'array',
            'resolved_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $report): void {
            if (empty($report->reference)) {
                $report->reference = self::nextReference();
            }
        });
    }

    public static function nextReference(): string
    {
        $maxId = (int) (self::query()->max('id') ?? 0);

        return 'QA-'.str_pad((string) ($maxId + 1), 4, '0', STR_PAD_LEFT);
    }

    public function events(): HasMany
    {
        return $this->hasMany(QaIssueEvent::class, 'qa_issue_report_id')->latest('id');
    }

    public function scopeStatus(Builder $query, ?string $status): Builder
    {
        if ($status === null || $status === '' || $status === 'all') {
            return $query;
        }

        return $query->where('status', $status);
    }

    public function screenshotUrl(): ?string
    {
        if (empty($this->screenshot_path)) {
            return null;
        }

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');

        return '/'.$prefix.'/reports/'.$this->id.'/screenshot';
    }

    public function videoUrl(): ?string
    {
        if (empty($this->video_path)) {
            return null;
        }

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');

        return '/'.$prefix.'/reports/'.$this->id.'/video';
    }

    public static function ideLink(?string $relativeFile, ?int $line = null): ?string
    {
        if ($relativeFile === null || $relativeFile === '') {
            return null;
        }

        $absPath = str_replace('\\', '/', base_path(ltrim($relativeFile, '/')));
        $editor = strtolower((string) config('qa-reporter.editor', 'vscode'));
        $lineSuffix = $line !== null && $line > 0 ? ':'.$line : '';

        return match ($editor) {
            'cursor' => "cursor://file/{$absPath}{$lineSuffix}",
            'phpstorm' => "phpstorm://open?file={$absPath}".($line ? "&line={$line}" : ''),
            'zed' => "zed://file/{$absPath}{$lineSuffix}",
            default => "vscode://file/{$absPath}{$lineSuffix}",
        };
    }

    /**
     * Render a structured, self-contained Markdown packet optimized for direct
     * handoff to coding agents or developers.
     */
    public function toAgentMarkdown(): string
    {
        $lines = [
            "# {$this->reference}: {$this->title}",
            '',
            '- **Status:** `'.$this->status.'` | **Severity:** `'.$this->severity.'` | **Category:** `'.$this->category.'`',
            '- **URL:** '.$this->page_url,
        ];

        if ($this->route_name) {
            $lines[] = '- **Laravel Route:** `'.$this->route_name.'`';
        }

        if ($this->inertia_component) {
            $lines[] = '- **Inertia Component:** `'.$this->inertia_component.'`';
        }

        $reporterParts = array_filter([
            $this->reporter_name ?: 'Guest',
            $this->reporter_email ? "<{$this->reporter_email}>" : null,
            $this->reporter_guard ? "guard={$this->reporter_guard}" : null,
            $this->reporter_role ? "role={$this->reporter_role}" : null,
            $this->reporter_user_id ? "id={$this->reporter_user_id}" : null,
            $this->effective_owner_id ? "owner_id={$this->effective_owner_id}" : null,
            $this->reporter_ip ? "ip={$this->reporter_ip}" : null,
        ]);
        $lines[] = '- **Reporter:** '.implode(' | ', $reporterParts);

        if ($this->device_summary) {
            $lines[] = '- **Device / Viewport:** '.$this->device_summary;
        }

        if ($this->request_id) {
            $lines[] = '- **Request ID:** `'.$this->request_id.'`';
        }

        if ($this->screenshot_path) {
            $lines[] = '- **Screenshot Stored:** `'.$this->screenshot_path.'`';
        }

        if ($this->video_path) {
            $lines[] = '- **Screen Recording Stored:** `'.$this->video_path.'`';
        }

        if (($this->occurrence_count ?? 1) > 1) {
            $lines[] = '- **Occurrences:** `'.$this->occurrence_count.'`';
        }

        if ($this->description) {
            $lines[] = '';
            $lines[] = '## Description';
            $lines[] = $this->description;
        }

        $sourceContext = is_array($this->page_state) && is_array($this->page_state['source_context'] ?? null)
            ? $this->page_state['source_context']
            : [];
        if ($sourceContext !== []) {
            $lines[] = '';
            $lines[] = '## Editor Source Files & Code Locations';
            if (! empty($sourceContext['debug_source'])) {
                $lines[] = '- **Exact JSX Debug Source:** `'.$sourceContext['debug_source'].'`';
            }
            if (! empty($sourceContext['matched_component']['file'])) {
                $matched = $sourceContext['matched_component'];
                $lines[] = '- **Pinpointed Component File:** `'.$matched['file'].':'.$matched['line'].'` (matched by '.$matched['matched_by'].')';
            }
            if (! empty($sourceContext['frontend_page'])) {
                $lines[] = '- **Frontend Page Entry:** `'.$sourceContext['frontend_page'].'`';
            }
            if (! empty($sourceContext['frontend_layout'])) {
                $lines[] = '- **Frontend Layout:** `'.$sourceContext['frontend_layout'].'`';
            }
            if (! empty($sourceContext['backend_controller']['file'])) {
                $ctrl = $sourceContext['backend_controller'];
                $lines[] = '- **Backend Controller:** `'.$ctrl['file'].':'.$ctrl['start_line'].'-'.$ctrl['end_line'].'` (`'.$ctrl['action'].'`)';
            }
            if (! empty($sourceContext['matched_component']['snippet'])) {
                $lines[] = '```tsx';
                $lines[] = $sourceContext['matched_component']['snippet'];
                $lines[] = '```';
            }
        }

        if (! empty($this->element_context)) {
            $lines[] = '';
            $lines[] = '## Target Element & Component Stack';
            $lines[] = '```json';
            $lines[] = (string) json_encode($this->element_context, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        $failedCalls = array_values(array_filter(
            (array) ($this->network_calls ?? []),
            static fn (mixed $call): bool => is_array($call) && (int) ($call['status'] ?? 0) >= 400 || (($call['ok'] ?? true) === false)
        ));
        $callsToShow = $failedCalls !== [] ? $failedCalls : array_slice((array) ($this->network_calls ?? []), -10);

        if ($callsToShow !== []) {
            $lines[] = '';
            $lines[] = $failedCalls !== [] ? '## Failed Network / API Calls' : '## Recent Network / API Calls';
            $lines[] = '```json';
            $lines[] = (string) json_encode($callsToShow, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        if (! empty($this->console_errors)) {
            $lines[] = '';
            $lines[] = '## Console Errors & Exceptions';
            $lines[] = '```json';
            $lines[] = (string) json_encode($this->console_errors, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        if ($this->server_log_excerpt) {
            $lines[] = '';
            $lines[] = '## Laravel Log Excerpt';
            $lines[] = '```log';
            $lines[] = $this->server_log_excerpt;
            $lines[] = '```';
        }

        $breadcrumbs = is_array($this->device_context) && is_array($this->device_context['breadcrumbs'] ?? null)
            ? $this->device_context['breadcrumbs']
            : [];
        if ($breadcrumbs !== []) {
            $lines[] = '';
            $lines[] = '## User Action Breadcrumbs';
            $lines[] = '```json';
            $lines[] = (string) json_encode(array_slice($breadcrumbs, -20), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        $backendTrace = is_array($this->page_state) && is_array($this->page_state['backend_trace'] ?? null)
            ? $this->page_state['backend_trace']
            : [];
        if ($backendTrace !== []) {
            $lines[] = '';
            $lines[] = '## Backend SQL & Exception Trace';
            $lines[] = '```json';
            $lines[] = (string) json_encode($backendTrace, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        if (! empty($this->page_state)) {
            $lines[] = '';
            $lines[] = '## Page & Auth State';
            $lines[] = '```json';
            $lines[] = (string) json_encode($this->page_state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        return implode("\n", $lines);
    }
}
