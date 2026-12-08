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
        'started_by',
        'started_at',
        'resolved_by',
        'resolution_commit',
        'resolution_branch',
        'resolution_pr',
        'resolution_notes',
        'resolved_at',
        'reopened_count',
        'last_reopened_at',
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
            'reopened_count' => 'integer',
            'device_context' => 'array',
            'element_context' => 'array',
            'page_state' => 'array',
            'console_errors' => 'array',
            'network_calls' => 'array',
            'started_at' => 'datetime',
            'resolved_at' => 'datetime',
            'last_reopened_at' => 'datetime',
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

    public function targetScreenshotUrl(int $index): ?string
    {
        $targets = is_array($this->element_context) ? ($this->element_context['targets'] ?? null) : null;
        if (! is_array($targets) || empty($targets[$index]['screenshot_path'])) {
            return null;
        }

        $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');

        return '/'.$prefix.'/reports/'.$this->id.'/target-screenshot/'.$index;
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
     * Render a high-signal, zero-fluff Markdown packet optimized for direct handoff
     * to coding agents. Driven strictly by captured error/target signals (never category),
     * omitting noisy 200 OK calls, unrelated INFO logs, null fields, and chrome props.
     */
    public function toAgentMarkdown(): string
    {
        $lines = [
            "# {$this->reference}: {$this->title}",
            '',
            '- **Status:** `'.$this->status.'` | **Severity:** `'.$this->severity.'`'.(($this->occurrence_count ?? 1) > 1 ? ' | **Occurrences:** `'.$this->occurrence_count.'`' : ''),
            '- **URL:** '.$this->page_url,
        ];

        $lifecycleParts = array_filter([
            $this->assigned_to ? "assigned={$this->assigned_to}" : null,
            $this->started_by ? "started_by={$this->started_by}" : null,
            $this->resolution_branch ? "branch=`{$this->resolution_branch}`" : null,
            $this->resolution_commit ? "commit=`{$this->resolution_commit}`" : null,
            $this->resolution_pr ? "pr=`{$this->resolution_pr}`" : null,
            $this->resolved_by ? "resolved_by={$this->resolved_by}" : null,
            ($this->reopened_count ?? 0) > 0 ? "reopened=×{$this->reopened_count}" : null,
        ]);
        if ($lifecycleParts !== []) {
            $lines[] = '- **Lifecycle:** '.implode(' · ', $lifecycleParts);
        }

        if ($this->inertia_component) {
            $lines[] = '- **Inertia Component:** `'.$this->inertia_component.'`';
        }
        if ($this->route_name) {
            $lines[] = '- **Laravel Route:** `'.$this->route_name.'`';
        }

        $reporterParts = array_filter([
            $this->reporter_name ?: 'Guest',
            $this->reporter_email ? "<{$this->reporter_email}>" : null,
            $this->reporter_guard ? "guard={$this->reporter_guard}" : null,
            $this->reporter_role ? "role={$this->reporter_role}" : null,
        ]);
        $lines[] = '- **Reporter:** '.implode(' | ', $reporterParts);

        $viewport = is_array($this->device_context) ? ($this->device_context['viewport'] ?? null) : null;
        $theme = is_array($this->device_context) ? ($this->device_context['theme'] ?? null) : null;
        if ($viewport || $theme) {
            $lines[] = '- **Viewport / Theme:** '.implode(' · ', array_filter([$viewport, $theme ? "theme={$theme}" : null]));
        }

        if ($this->screenshot_path) {
            $lines[] = '- **Screenshot:** `'.$this->screenshot_path.'`';
        }
        if ($this->video_path) {
            $lines[] = '- **Screen Clip:** `'.$this->video_path.'`';
        }

        if ($this->description) {
            $lines[] = '';
            $lines[] = '## Description';
            $lines[] = $this->description;
        }

        $selectedErrors = is_array($this->element_context) && is_array($this->element_context['selected_errors'] ?? null)
            ? array_filter($this->element_context['selected_errors'], 'is_string')
            : [];
        if ($selectedErrors !== []) {
            $lines[] = '';
            $lines[] = '## Reporter-Selected Errors';
            foreach ($selectedErrors as $errItem) {
                $lines[] = '- `'.$errItem.'`';
            }
        }

        $targets = [];
        if (is_array($this->element_context)) {
            $rawTargets = is_array($this->element_context['targets'] ?? null) && $this->element_context['targets'] !== []
                ? $this->element_context['targets']
                : (isset($this->element_context['selector']) ? [$this->element_context] : []);
            foreach ($rawTargets as $idx => $t) {
                if (! is_array($t) || empty($t['selector'])) {
                    continue;
                }
                $compChain = ! empty($t['react_components']) && is_array($t['react_components'])
                    ? implode(' < ', array_slice($t['react_components'], 0, 5))
                    : ($t['tag'] ?? 'element');
                $line = '#'.($idx + 1).' `<'.($t['tag'] ?? 'el').'>` (`'.$compChain.'`) · selector: `'.$t['selector'].'`';
                if (! empty($t['text'])) {
                    $line .= ' · text: "'.$t['text'].'"';
                }
                if (! empty($t['layout']) && is_array($t['layout'])) {
                    $ly = $t['layout'];
                    $layoutParts = array_filter([
                        ! empty($ly['quadrant']) ? 'pos='.$ly['quadrant'].(! empty($ly['viewport']) ? ' of '.$ly['viewport'] : '') : null,
                        ! empty($ly['parent_display']) ? 'parent='.$ly['parent_display'].(! empty($ly['parent_justify']) ? '(justify='.$ly['parent_justify'].')' : '') : null,
                        ! empty($ly['css']) && is_array($ly['css']) ? implode(' ', array_filter([
                            ! empty($ly['css']['height']) ? 'h='.$ly['css']['height'] : null,
                            ! empty($ly['css']['border_radius']) ? 'r='.$ly['css']['border_radius'] : null,
                        ])) : null,
                    ]);
                    if ($layoutParts !== []) {
                        $line .= ' · layout: `'.implode(' · ', $layoutParts).'`';
                    }
                }
                if (! empty($t['control_state']) && is_array($t['control_state'])) {
                    $cs = $t['control_state'];
                    $parts = array_filter([
                        ! empty($cs['disabled']) ? 'disabled' : null,
                        ! empty($cs['validation_message']) ? 'validation="'.$cs['validation_message'].'"' : null,
                        ! empty($cs['form_invalid_fields']) && is_array($cs['form_invalid_fields']) ? 'invalid=['.implode(',', $cs['form_invalid_fields']).']' : null,
                    ]);
                    if ($parts !== []) {
                        $line .= ' · state: `'.implode(' ', $parts).'`';
                    }
                }
                if (! empty($t['note'])) {
                    $line .= ' · note: _'.$t['note'].'_';
                }
                if (! empty($t['screenshot_path'])) {
                    $line .= ' · crop: `'.$t['screenshot_path'].'`';
                }
                $targets[] = $line;
            }
        }

        $pageHost = (string) (parse_url($this->page_url, PHP_URL_HOST) ?? '');
        $failedCalls = array_values(array_filter(
            (array) ($this->network_calls ?? []),
            static function (mixed $call) use ($pageHost): bool {
                if (! is_array($call)) {
                    return false;
                }
                $status = (int) ($call['status'] ?? 0);
                $isFailure = ($status >= 400) || (($call['ok'] ?? true) === false);
                if (! $isFailure) {
                    return false;
                }
                // Suppress third-party aborted HTTP 0 calls (e.g. reCAPTCHA/analytics iframe teardown).
                $callHost = (string) (parse_url((string) ($call['url'] ?? ''), PHP_URL_HOST) ?? '');
                if ($status === 0 && $callHost !== '' && $pageHost !== '' && strcasecmp($callHost, $pageHost) !== 0 && ($call['tier'] ?? '') !== 'critical') {
                    return false;
                }

                return true;
            }
        ));

        $errsToShow = [];
        if (! empty($this->console_errors)) {
            $nonBgErrors = array_values(array_filter((array) $this->console_errors, static fn (mixed $e): bool => is_array($e) && ($e['tier'] ?? '') !== 'background'));
            $errsToShow = $nonBgErrors !== [] ? $nonBgErrors : array_slice((array) $this->console_errors, -5);
        }

        $backendTrace = is_array($this->page_state) && is_array($this->page_state['backend_trace'] ?? null)
            ? $this->page_state['backend_trace']
            : [];
        $hasBackendAnomalies = ! empty($backendTrace['exceptions']) || ! empty($backendTrace['n_plus_one_warnings']) || ! empty($backendTrace['watchdog_alerts']);
        $slowQueries = array_values(array_filter((array) ($backendTrace['notable_queries'] ?? []), static fn (mixed $q): bool => is_array($q) && ! empty($q['slow'])));

        $sourceContext = is_array($this->page_state) && is_array($this->page_state['source_context'] ?? null)
            ? $this->page_state['source_context']
            : [];
        $matchedList = is_array($sourceContext['matched_components'] ?? null) && $sourceContext['matched_components'] !== []
            ? $sourceContext['matched_components']
            : (! empty($sourceContext['matched_component']['file']) ? [$sourceContext['matched_component']] : []);

        if ($targets !== []) {
            $lines[] = '';
            $lines[] = '## Selected Targets';
            foreach ($targets as $targetLine) {
                $lines[] = '- '.$targetLine;
            }
        }

        $frontendLocationLines = [];
        $referenceLocationLines = [];
        if ($sourceContext !== []) {
            if (! empty($sourceContext['debug_source'])) {
                $frontendLocationLines[] = '- **Exact JSX Tag:** `'.$sourceContext['debug_source'].'`';
            }
            foreach ($matchedList as $m) {
                $idxLabel = isset($m['target_index']) ? '#'.$m['target_index'].' ' : '';
                $noteLabel = ! empty($m['note']) ? " — _{$m['note']}_" : '';
                $frontendLocationLines[] = '- **Pinpointed '.$idxLabel.'File:** `'.$m['file'].':'.$m['line'].'`'.$noteLabel;
            }
            if (! empty($sourceContext['frontend_page'])) {
                $frontendLocationLines[] = '- **Frontend Page Entry:** `'.$sourceContext['frontend_page'].'`';
            }
            if (! empty($sourceContext['related_components']) && is_array($sourceContext['related_components'])) {
                $frontendLocationLines[] = '- **Related Target Components:** `'.implode('`, `', array_slice($sourceContext['related_components'], 0, 5)).'`';
            }
            if (! empty($sourceContext['frontend_layout'])) {
                $referenceLocationLines[] = '- **Layout:** `'.$sourceContext['frontend_layout'].'`';
            }
            if (! empty($sourceContext['backend_controller']['file'])) {
                $ctrl = $sourceContext['backend_controller'];
                $referenceLocationLines[] = '- **Backend Controller:** `'.$ctrl['file'].':'.$ctrl['start_line'].'-'.$ctrl['end_line'].'` (`'.$ctrl['action'].'`)';
            }
        }

        $hasErrorSignals = $failedCalls !== [] || $errsToShow !== [] || $hasBackendAnomalies || $slowQueries !== [];
        if ($frontendLocationLines !== [] || (! $hasErrorSignals && $referenceLocationLines !== [])) {
            $lines[] = '';
            $lines[] = '## Editor Source Files & Code Locations';
            foreach ($frontendLocationLines as $l) {
                $lines[] = $l;
            }
            foreach ($matchedList as $m) {
                if (! empty($m['snippet'])) {
                    $lines[] = '```tsx';
                    $lines[] = $m['snippet'];
                    $lines[] = '```';
                }
            }
            if ($hasErrorSignals) {
                foreach ($referenceLocationLines as $l) {
                    $lines[] = $l;
                }
            }
        }

        if ($failedCalls !== []) {
            $nonBg = array_values(array_filter($failedCalls, static fn (array $c): bool => ($c['tier'] ?? '') !== 'background'));
            $callsToInclude = $nonBg !== [] ? $nonBg : array_slice($failedCalls, -5);
            $lines[] = '';
            $lines[] = '## Failed Network / API Calls';
            foreach ($callsToInclude as $call) {
                $countSuffix = (int) ($call['count'] ?? 1) > 1 ? ' (×'.$call['count'].')' : '';
                $trigSuffix = ! empty($call['triggered_by']) ? ' after `'.$call['triggered_by'].'`' : '';
                $lines[] = '- `'.($call['method'] ?? 'REQ').' '.($call['url'] ?? '').'` -> **HTTP '.($call['status'] ?? 'ERR').'**'.$countSuffix.$trigSuffix.(! empty($call['request_id']) ? ' (req `'.$call['request_id'].'`)' : '');
                if (! empty($call['error_excerpt'])) {
                    $lines[] = '  - Error: `'.str_replace("\n", ' ', mb_strimwidth((string) $call['error_excerpt'], 0, 260, '…')).'`';
                }
            }
        }

        if ($errsToShow !== []) {
            $lines[] = '';
            $lines[] = '## Console Errors & Exceptions';
            foreach ($errsToShow as $err) {
                if (! is_array($err)) {
                    continue;
                }
                $cnt = (int) ($err['count'] ?? 1) > 1 ? ' (×'.$err['count'].')' : '';
                $lines[] = '- **'.strtoupper((string) ($err['level'] ?? 'error')).'**'.$cnt.': `'.mb_strimwidth((string) ($err['message'] ?? ''), 0, 320, '…').'`';
            }
        }

        if ($hasBackendAnomalies || $slowQueries !== []) {
            $lines[] = '';
            $lines[] = '## Backend SQL & Exception Trace';
            $lines[] = '```json';
            $lines[] = (string) json_encode(array_filter([
                'exceptions' => $backendTrace['exceptions'] ?? null,
                'n_plus_one_warnings' => $backendTrace['n_plus_one_warnings'] ?? null,
                'watchdog_alerts' => $backendTrace['watchdog_alerts'] ?? null,
                'slow_queries' => $slowQueries ?: null,
            ]), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        $hasServerFailures = ! empty($backendTrace['exceptions'])
            || array_filter($failedCalls, static fn (array $c): bool => (int) ($c['status'] ?? 0) >= 500) !== [];
        if ($this->server_log_excerpt) {
            $isFallbackExcerpt = str_starts_with($this->server_log_excerpt, '[Fallback:');
            $relevantLines = array_values(array_filter(
                explode("\n", $this->server_log_excerpt),
                fn (string $l): bool => ($this->request_id && str_contains($l, $this->request_id))
                    || preg_match('/\.(ERROR|CRITICAL|ALERT|EMERGENCY):/i', $l) === 1
            ));
            $isPureInfoLog = $relevantLines === [] && preg_match('/\.(INFO|DEBUG):/i', $this->server_log_excerpt) === 1;
            if (! $isPureInfoLog && ($relevantLines !== [] || $hasServerFailures)) {
                $excerpt = $relevantLines !== [] ? implode("\n", array_slice($relevantLines, -15)) : mb_strimwidth($this->server_log_excerpt, 0, 1200, '…');
                $lines[] = '';
                $lines[] = $isFallbackExcerpt ? '## Laravel Error Log Excerpt (Fallback: recent app errors)' : '## Laravel Error Log Excerpt';
                $lines[] = '```log';
                $lines[] = $excerpt;
                $lines[] = '```';
            }
        }

        $breadcrumbs = is_array($this->device_context) && is_array($this->device_context['breadcrumbs'] ?? null)
            ? $this->device_context['breadcrumbs']
            : [];
        if ($breadcrumbs !== []) {
            $compactTrail = array_map(
                static fn (mixed $b): string => is_array($b) ? (string) ($b['label'] ?? '') : '',
                array_slice($breadcrumbs, -10)
            );
            $compactTrail = array_values(array_filter($compactTrail));
            if ($compactTrail !== []) {
                $lines[] = '';
                $lines[] = '## User Action Breadcrumbs';
                $lines[] = implode(' -> ', $compactTrail);
            }
        }

        if (! $hasErrorSignals && $referenceLocationLines !== []) {
            $lines[] = '';
            $lines[] = '## Backend & Layout Reference Context';
            foreach ($referenceLocationLines as $l) {
                $lines[] = $l;
            }
        }

        $rawProps = is_array($this->page_state['prop_summary'] ?? null) ? $this->page_state['prop_summary'] : [];
        $ignoredPropKeys = array_flip([
            'seo', 'favicon', 'brandLogos', 'preloader', 'recaptcha', 'calendlyUrl',
            'cartItemIds', 'currentLang', 'instructorShell', 'activeSessionPrompt',
            'deletedAccountPopup', 'impersonation', 'auth', 'flash', 'aiStatus', 'upgradeModal',
        ]);
        $signalProps = array_diff_key($rawProps, $ignoredPropKeys);
        if (isset($signalProps['errors']) && $signalProps['errors'] === '{}') {
            unset($signalProps['errors']);
        }
        if ($signalProps !== []) {
            $lines[] = '';
            $lines[] = '## Relevant Page Props';
            $lines[] = '```json';
            $lines[] = (string) json_encode($signalProps, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
            $lines[] = '```';
        }

        return implode("\n", $lines);
    }
}
