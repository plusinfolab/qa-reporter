<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>QA Reporter · Triage Console ({{ $environment }})</title>
    <style>
        :root {
            color-scheme: dark;
            --bg: #09090b;
            --card: #111114;
            --muted: #18181b;
            --border: #27272a;
            --text: #f4f4f5;
            --sub: #a1a1aa;
            --accent: #3b82f6;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            background: var(--bg);
            color: var(--text);
            font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            font-size: 13px;
        }
        a { color: inherit; text-decoration: none; }
        .topbar {
            position: sticky;
            top: 0;
            z-index: 30;
            background: rgba(9, 9, 11, 0.92);
            backdrop-filter: blur(12px);
            border-bottom: 1px solid var(--border);
            padding: 12px 20px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }
        .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 15px; }
        .env-pill {
            font-size: 10px;
            text-transform: uppercase;
            padding: 2px 8px;
            border-radius: 999px;
            background: rgba(245, 158, 11, 0.15);
            color: #fbbf24;
            border: 1px solid rgba(245, 158, 11, 0.3);
        }
        .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
        .tab {
            padding: 6px 11px;
            border-radius: 8px;
            border: 1px solid var(--border);
            background: var(--card);
            color: var(--sub);
            font-size: 12px;
            font-weight: 600;
        }
        .tab.active { background: #fafafa; color: #09090b; border-color: #fafafa; }
        .layout {
            max-width: 1520px;
            margin: 0 auto;
            display: grid;
            grid-template-columns: 380px 1fr;
            min-height: calc(100vh - 57px);
        }
        @media (max-width: 1024px) {
            .layout { grid-template-columns: 1fr; }
        }
        .inbox {
            border-right: 1px solid var(--border);
            background: var(--card);
            display: flex;
            flex-direction: column;
        }
        .filters { padding: 12px; border-bottom: 1px solid var(--border); display: flex; gap: 8px; flex-wrap: wrap; }
        input, select, textarea {
            background: #09090b;
            color: var(--text);
            border: 1px solid #3f3f46;
            border-radius: 8px;
            padding: 7px 10px;
            font-size: 12px;
            font-family: inherit;
        }
        .btn {
            border: 1px solid #3f3f46;
            background: #27272a;
            color: #fafafa;
            border-radius: 8px;
            padding: 7px 12px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .btn-primary { background: #fafafa; color: #09090b; border-color: #fafafa; }
        .list-item {
            display: block;
            padding: 12px 14px;
            border-bottom: 1px solid var(--border);
            transition: background 0.15s;
        }
        .list-item:hover { background: var(--muted); }
        .list-item.active { background: #1e293b; border-left: 3px solid var(--accent); }
        .badge {
            display: inline-block;
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            padding: 2px 7px;
            border-radius: 6px;
            border: 1px solid transparent;
        }
        .sev-critical { background: rgba(244,63,94,.16); color: #fda4af; border-color: rgba(244,63,94,.35); }
        .sev-high { background: rgba(249,115,22,.16); color: #fdba74; border-color: rgba(249,115,22,.35); }
        .sev-medium { background: rgba(59,130,246,.16); color: #93c5fd; border-color: rgba(59,130,246,.35); }
        .sev-low { background: rgba(161,161,170,.16); color: #d4d4d8; border-color: rgba(161,161,170,.35); }
        .status-open { background: rgba(244,63,94,.15); color: #fda4af; }
        .status-in_progress { background: rgba(245,158,11,.15); color: #fcd34d; }
        .status-resolved, .status-verified { background: rgba(16,185,129,.15); color: #6ee7b7; }
        .status-wont_fix { background: rgba(113,113,122,.2); color: #d4d4d8; }
        .detail { padding: 20px 24px; overflow-y: auto; }
        .meta-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
            gap: 10px;
            margin: 16px 0;
        }
        .meta-box {
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 10px;
            padding: 10px 12px;
        }
        .meta-label { font-size: 10px; text-transform: uppercase; color: var(--sub); font-weight: 700; margin-bottom: 4px; }
        .meta-val { font-size: 12px; word-break: break-word; }
        .section {
            margin-top: 16px;
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 12px;
            overflow: hidden;
        }
        .section-head {
            padding: 10px 14px;
            background: var(--muted);
            border-bottom: 1px solid var(--border);
            font-weight: 700;
            font-size: 12px;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .section-body { padding: 14px; }
        pre {
            margin: 0;
            white-space: pre-wrap;
            word-break: break-word;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            line-height: 1.5;
            color: #d4d4d8;
            max-height: 360px;
            overflow: auto;
        }
        .net-row {
            display: grid;
            grid-template-columns: 60px 64px 1fr 70px;
            gap: 8px;
            padding: 7px 0;
            border-bottom: 1px solid var(--border);
            font-family: ui-monospace, monospace;
            font-size: 11px;
        }
        .net-row:last-child { border-bottom: none; }
        .cli-bar { font-family: ui-monospace, monospace; font-size: 11px; color: var(--sub); }
    </style>
</head>
<body>
    <header class="topbar">
        <div class="brand">
            <span>QA Reporter Console</span>
            <span class="env-pill">{{ $environment }}</span>
            <span class="cli-bar">CLI: <code>php artisan qa:list</code> · MCP: <code>{{ $prefix }}/mcp</code></span>
        </div>

        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <nav class="tabs">
                @foreach (['open' => 'Open', 'in_progress' => 'In Progress', 'resolved' => 'Resolved', 'all' => 'All'] as $key => $label)
                    <a class="tab {{ $filters['status'] === $key ? 'active' : '' }}"
                       href="{{ $prefix }}?status={{ $key }}&severity={{ urlencode($filters['severity']) }}&search={{ urlencode($filters['search']) }}">
                        {{ $label }} ({{ $counts[$key] ?? 0 }})
                    </a>
                @endforeach
            </nav>

            <form method="POST" action="{{ $prefix }}/logout" style="margin:0;">
                @csrf
                <button class="btn" type="submit">Lock</button>
            </form>
        </div>
    </header>

    <div class="layout">
        <aside class="inbox">
            <form method="GET" action="{{ $prefix }}" class="filters">
                <input type="hidden" name="status" value="{{ $filters['status'] }}">
                <input type="text" name="search" value="{{ $filters['search'] }}" placeholder="Search ref, title, URL..." style="flex:1; min-width:140px;">
                <select name="severity">
                    <option value="all">All Sev</option>
                    @foreach ($severities as $sev)
                        <option value="{{ $sev }}" @selected($filters['severity'] === $sev)>{{ ucfirst($sev) }}</option>
                    @endforeach
                </select>
                <button type="submit" class="btn">Filter</button>
            </form>

            <div style="overflow-y:auto; flex:1;">
                @forelse ($reports as $item)
                    <a href="{{ $prefix }}?status={{ urlencode($filters['status']) }}&severity={{ urlencode($filters['severity']) }}&search={{ urlencode($filters['search']) }}&issue={{ $item->id }}"
                       class="list-item {{ $selected && $selected->id === $item->id ? 'active' : '' }}">
                        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:6px;">
                            <span style="font-family:monospace; font-weight:700; color:#93c5fd;">{{ $item->reference }}</span>
                            <div style="display:flex; gap:4px;">
                                <span class="badge sev-{{ $item->severity }}">{{ $item->severity }}</span>
                                <span class="badge status-{{ $item->status }}">{{ str_replace('_', ' ', $item->status) }}</span>
                            </div>
                        </div>
                        <div style="font-weight:600; margin-bottom:4px; line-height:1.35;">{{ $item->title }}</div>
                        <div style="font-size:11px; color:var(--sub); display:flex; justify-content:space-between; gap:8px;">
                            <span>{{ $item->inertia_component ?: parse_url($item->page_url, PHP_URL_PATH) }}</span>
                            <span>{{ $item->created_at?->diffForHumans() }}</span>
                        </div>
                        <div style="font-size:11px; color:#71717a; margin-top:3px;">
                            By {{ $item->reporter_name ?: 'Guest' }} ({{ $item->reporter_guard ?: 'guest' }})
                        </div>
                    </a>
                @empty
                    <div style="padding:32px 16px; text-align:center; color:var(--sub);">
                        No QA reports match these filters.
                    </div>
                @endforelse
            </div>

            @if ($reports->hasPages())
                <div style="padding:10px 14px; border-top:1px solid var(--border); display:flex; justify-content:space-between;">
                    @if ($reports->previousPageUrl())
                        <a class="btn" href="{{ $reports->previousPageUrl() }}">Prev</a>
                    @else
                        <span></span>
                    @endif
                    @if ($reports->nextPageUrl())
                        <a class="btn" href="{{ $reports->nextPageUrl() }}">Next</a>
                    @endif
                </div>
            @endif
        </aside>

        <main class="detail">
            @if ($selected)
                <div style="display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:12px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
                            <span style="font-family:monospace; font-size:14px; font-weight:800; color:#93c5fd;">{{ $selected->reference }}</span>
                            <span class="badge sev-{{ $selected->severity }}">{{ $selected->severity }}</span>
                            <span class="badge status-{{ $selected->status }}" id="status-badge">{{ str_replace('_', ' ', $selected->status) }}</span>
                            <span class="badge" style="background:#27272a; color:#d4d4d8;">{{ $selected->category }}</span>
                        </div>
                        <h1 style="margin:0; font-size:20px;">{{ $selected->title }}</h1>
                        <div style="margin-top:6px; font-size:12px; color:var(--sub);">
                            <a href="{{ $selected->page_url }}" target="_blank" rel="noreferrer" style="text-decoration:underline;">{{ $selected->page_url }}</a>
                        </div>
                    </div>

                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary" id="copy-agent-btn">Copy Agent Prompt</button>
                        <a class="btn" href="{{ $prefix }}/reports/{{ $selected->id }}/prompt" target="_blank">Raw .md</a>
                    </div>
                </div>

                @if ($selected->description)
                    <div class="section">
                        <div class="section-head"><span>Description & Reproduction Notes</span></div>
                        <div class="section-body" style="white-space:pre-wrap; line-height:1.55;">{{ $selected->description }}</div>
                    </div>
                @endif

                <div class="meta-grid">
                    <div class="meta-box">
                        <div class="meta-label">Reporter Accountability</div>
                        <div class="meta-val">
                            <strong>{{ $selected->reporter_name ?: 'Guest' }}</strong>
                            @if ($selected->reporter_email)
                                <br>{{ $selected->reporter_email }}
                            @endif
                            <br>Guard: <code>{{ $selected->reporter_guard }}</code> · Role: {{ $selected->reporter_role ?: 'guest' }}
                            @if ($selected->reporter_user_id)
                                <br>User ID: {{ $selected->reporter_user_id }} @if ($selected->effective_owner_id) · Owner ID: {{ $selected->effective_owner_id }} @endif
                            @endif
                        </div>
                    </div>
                    <div class="meta-box">
                        <div class="meta-label">Network & Client Device</div>
                        <div class="meta-val">
                            IP: <code>{{ $selected->reporter_ip ?: 'unknown' }}</code><br>
                            {{ $selected->device_summary ?: 'Unknown device' }}<br>
                            Theme: {{ data_get($selected->device_context, 'theme', 'n/a') }} · TZ: {{ data_get($selected->device_context, 'timezone', 'n/a') }}
                        </div>
                    </div>
                    <div class="meta-box">
                        <div class="meta-label">Laravel & Inertia Context</div>
                        <div class="meta-val">
                            Component: <code>{{ $selected->inertia_component ?: 'n/a' }}</code><br>
                            Route: <code>{{ $selected->route_name ?: 'n/a' }}</code><br>
                            Request ID: <code>{{ $selected->request_id ?: 'n/a' }}</code>
                        </div>
                    </div>
                    <div class="meta-box">
                        <div class="meta-label">Resolution Accountability</div>
                        <div class="meta-val" id="resolution-summary">
                            Assigned: {{ $selected->assigned_to ?: 'Unassigned' }}<br>
                            Resolved by: {{ $selected->resolved_by ?: 'Pending' }}<br>
                            @if ($selected->resolution_commit)
                                Commit: <code>{{ $selected->resolution_commit }}</code>
                            @endif
                            @if ($selected->resolved_at)
                                <br>{{ $selected->resolved_at->toDayDateTimeString() }}
                            @endif
                        </div>
                    </div>
                </div>

                <!-- Resolution Form -->
                <div class="section">
                    <div class="section-head"><span>Update Status & Resolution Audit</span></div>
                    <div class="section-body">
                        <form id="resolve-form" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px;">
                            <div>
                                <div class="meta-label">Status</div>
                                <select name="status" style="width:100%;">
                                    @foreach ($statuses as $st)
                                        <option value="{{ $st }}" @selected($selected->status === $st)>{{ ucwords(str_replace('_', ' ', $st)) }}</option>
                                    @endforeach
                                </select>
                            </div>
                            <div>
                                <div class="meta-label">Assigned To</div>
                                <input type="text" name="assigned_to" value="{{ $selected->assigned_to }}" placeholder="Dev / Agent name" style="width:100%;">
                            </div>
                            <div>
                                <div class="meta-label">Commit / PR Reference</div>
                                <input type="text" name="resolution_commit" value="{{ $selected->resolution_commit }}" placeholder="e.g. PR #2270 / sha" style="width:100%;">
                            </div>
                            <div style="grid-column:1 / -1;">
                                <div class="meta-label">Resolution Notes</div>
                                <textarea name="resolution_notes" rows="2" placeholder="Root cause and verification summary..." style="width:100%;">{{ $selected->resolution_notes }}</textarea>
                            </div>
                            <div style="grid-column:1 / -1; display:flex; align-items:center; justify-content:space-between;">
                                <span id="save-status" style="font-size:12px; color:#6ee7b7;"></span>
                                <button type="submit" class="btn btn-primary">Save Resolution Update</button>
                            </div>
                        </form>
                    </div>
                </div>

                @if ($selected->screenshotUrl())
                    <div class="section">
                        <div class="section-head">
                            <span>Screenshot</span>
                            <a href="{{ $selected->screenshotUrl() }}" target="_blank" class="btn" style="padding:4px 8px; font-size:11px;">Open Full Size</a>
                        </div>
                        <div class="section-body">
                            <img src="{{ $selected->screenshotUrl() }}" alt="Issue screenshot" style="max-width:100%; max-height:460px; border-radius:8px; border:1px solid var(--border);">
                        </div>
                    </div>
                @endif

                @if (! empty($selected->element_context))
                    <div class="section">
                        <div class="section-head"><span>Picked Element & React Component Stack</span></div>
                        <div class="section-body">
                            <pre>{{ json_encode($selected->element_context, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) }}</pre>
                        </div>
                    </div>
                @endif

                <div class="section">
                    <div class="section-head"><span>Network / API Calls ({{ count($selected->network_calls ?? []) }})</span></div>
                    <div class="section-body">
                        @forelse (array_reverse($selected->network_calls ?? []) as $call)
                            <div class="net-row">
                                <span style="font-weight:700;">{{ $call['method'] ?? 'GET' }}</span>
                                <span style="color:{{ ((int)($call['status'] ?? 0) >= 400 || ($call['ok'] ?? true) === false) ? '#fda4af' : '#6ee7b7' }}; font-weight:700;">
                                    {{ $call['status'] ?? 'ERR' }}
                                </span>
                                <span>
                                    {{ $call['url'] ?? '' }}
                                    @if (! empty($call['error_excerpt']))
                                        <div style="color:#fda4af; margin-top:2px;">{{ $call['error_excerpt'] }}</div>
                                    @endif
                                </span>
                                <span style="text-align:right; color:var(--sub);">{{ $call['duration_ms'] ?? 0 }}ms</span>
                            </div>
                        @empty
                            <div style="color:var(--sub);">No API calls recorded before submission.</div>
                        @endforelse
                    </div>
                </div>

                @if (! empty($selected->console_errors))
                    <div class="section">
                        <div class="section-head"><span>Console Errors & Exceptions ({{ count($selected->console_errors) }})</span></div>
                        <div class="section-body">
                            <pre>{{ json_encode($selected->console_errors, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) }}</pre>
                        </div>
                    </div>
                @endif

                @if ($selected->server_log_excerpt)
                    <div class="section">
                        <div class="section-head"><span>Correlated Laravel Log Excerpt</span></div>
                        <div class="section-body">
                            <pre>{{ $selected->server_log_excerpt }}</pre>
                        </div>
                    </div>
                @endif

                @if (! empty($selected->page_state))
                    <div class="section">
                        <div class="section-head"><span>Redacted Page & Props State</span></div>
                        <div class="section-body">
                            <pre>{{ json_encode($selected->page_state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) }}</pre>
                        </div>
                    </div>
                @endif

                <div class="section">
                    <div class="section-head"><span>Accountability Timeline</span></div>
                    <div class="section-body">
                        @foreach ($selected->events as $ev)
                            <div style="padding:8px 0; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; gap:12px;">
                                <div>
                                    <strong>{{ $ev->actor_name ?: 'System' }}</strong>
                                    <span style="color:var(--sub);">({{ $ev->actor_type ?: 'system' }})</span>
                                    — {{ $ev->note }}
                                </div>
                                <span style="color:var(--sub); font-size:11px; white-space:nowrap;">{{ $ev->created_at?->toDateTimeString() }}</span>
                            </div>
                        @endforeach
                    </div>
                </div>

                <script>
                    (function () {
                        const agentPrompt = @json($selectedPrompt);
                        const copyBtn = document.getElementById('copy-agent-btn');
                        if (copyBtn) {
                            copyBtn.addEventListener('click', async () => {
                                await navigator.clipboard.writeText(agentPrompt);
                                copyBtn.textContent = 'Copied Prompt!';
                                setTimeout(() => { copyBtn.textContent = 'Copy Agent Prompt'; }, 2000);
                            });
                        }

                        const form = document.getElementById('resolve-form');
                        if (form) {
                            form.addEventListener('submit', async (e) => {
                                e.preventDefault();
                                const statusEl = document.getElementById('save-status');
                                statusEl.textContent = 'Saving...';
                                const fd = new FormData(form);
                                const payload = Object.fromEntries(fd.entries());
                                const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
                                const res = await fetch(@json($prefix . '/api/reports/' . $selected->id), {
                                    method: 'PATCH',
                                    headers: {
                                        'Content-Type': 'application/json',
                                        'Accept': 'application/json',
                                        'X-CSRF-TOKEN': token,
                                    },
                                    body: JSON.stringify(payload),
                                });
                                if (res.ok) {
                                    statusEl.textContent = 'Saved! Reloading...';
                                    setTimeout(() => window.location.reload(), 400);
                                } else {
                                    statusEl.style.color = '#fda4af';
                                    statusEl.textContent = 'Failed to save update (' + res.status + ').';
                                }
                            });
                        }
                    })();
                </script>
            @else
                <div style="padding:80px 20px; text-align:center; color:var(--sub);">
                    <h2 style="margin:0 0 8px; color:var(--text);">No QA Issue Selected</h2>
                    <p>Submit an issue from the floating <strong>Report Issue</strong> button on any page, or switch status filters above.</p>
                </div>
            @endif
        </main>
    </div>
</body>
</html>
