import React, { useState } from 'react';
import axios from 'axios';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Database,
    RefreshCw,
    Save,
    Settings,
    ShieldCheck,
    Sparkles,
    Terminal,
    Trash2,
} from 'lucide-react';

export interface QaRuntimeSettings {
    editor: string;
    prune_after_days: number;
    auto_prune_schedule: boolean;
    deduplicate_window_minutes: number;
    capture_sql_telemetry: boolean;
    watchdog_enabled: boolean;
    watchdog_slow_ms: number;
    watchdog_n_plus_one_threshold: number;
    webhook_url: string;
}

export interface QaHealthCheckItem {
    key: string;
    label: string;
    ok: boolean;
    detail: string;
}

interface QaSettingsViewProps {
    prefix: string;
    csrfToken: string;
    initialSettings: QaRuntimeSettings;
    initialHealth: QaHealthCheckItem[];
    onboarding: Record<string, string>;
    onToast: (msg: string) => void;
    onCountsUpdated?: (counts: Record<string, number>) => void;
}

export default function QaSettingsView({
    prefix,
    csrfToken,
    initialSettings,
    initialHealth,
    onboarding,
    onToast,
    onCountsUpdated,
}: QaSettingsViewProps) {
    const [form, setForm] = useState<QaRuntimeSettings>(initialSettings);
    const [health, setHealth] = useState<QaHealthCheckItem[]>(initialHealth);
    const [saving, setSaving] = useState(false);
    const [pruning, setPruning] = useState(false);
    const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);

    const handleCopy = (key: string, value: string) => {
        void navigator.clipboard?.writeText(value);
        setCopiedSnippet(key);
        onToast('Copied setup snippet to clipboard.');
        window.setTimeout(() => {
            setCopiedSnippet((prev) => (prev === key ? null : prev));
        }, 1800);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        try {
            const res = await axios.put<{
                settings?: QaRuntimeSettings;
                health?: QaHealthCheckItem[];
            }>(
                `${prefix}/api/settings`,
                {
                    ...form,
                    webhook_url: form.webhook_url.trim() || null,
                },
                { headers: { 'X-CSRF-TOKEN': csrfToken } },
            );
            if (res.data?.settings) {
                setForm(res.data.settings);
            }
            if (Array.isArray(res.data?.health)) {
                setHealth(res.data.health);
            }
            onToast('QA settings saved.');
        } catch (err: unknown) {
            const axiosErr = axios.isAxiosError(err) ? err : null;
            const msg =
                (axiosErr?.response?.data as { message?: string } | undefined)?.message ||
                'Could not save settings. Check field values.';
            onToast(msg);
        } finally {
            setSaving(false);
        }
    };

    const handlePruneNow = async () => {
        setPruning(true);
        try {
            const res = await axios.post<{
                deleted: number;
                counts?: Record<string, number>;
            }>(
                `${prefix}/api/prune`,
                { days: form.prune_after_days },
                { headers: { 'X-CSRF-TOKEN': csrfToken } },
            );
            if (res.data?.counts && onCountsUpdated) {
                onCountsUpdated(res.data.counts);
            }
            onToast(`Pruned ${res.data?.deleted ?? 0} closed issue(s) older than ${form.prune_after_days} day(s).`);
        } catch {
            onToast('Failed to prune closed issues.');
        } finally {
            setPruning(false);
        }
    };

    const passedChecks = health.filter((h) => h.ok).length;

    const snippetBlocks: Array<{ key: string; title: string; subtitle: string; code: string }> = [
        {
            key: 'install',
            title: '1. Quick Initialize & Health Check',
            subtitle: 'Run on any host Laravel app after installing package',
            code: onboarding.install || 'php artisan qa:install --migrate --write-env --mcp\nphp artisan qa:doctor',
        },
        {
            key: 'env',
            title: '2. Staging .env Configuration',
            subtitle: 'Restricts triage board to admins or passcode login on staging',
            code: onboarding.env || '',
        },
        {
            key: 'composer',
            title: '3. Install in Another Laravel Project (e.g. Sanchara)',
            subtitle: 'Uses the standalone GitHub Composer repository',
            code: onboarding.composer || '',
        },
        {
            key: 'mcp_stdio',
            title: '4. AI Agent MCP Setup (.mcp.json & Remote HTTP)',
            subtitle: 'Works locally via Artisan stdio or remotely via Bearer token',
            code: `${onboarding.mcp_stdio || ''}\n\n# ${onboarding.mcp_http || ''}`,
        },
    ];

    return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Runtime Settings */}
            <form
                onSubmit={handleSave}
                className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-5"
            >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 dark:border-slate-800">
                    <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            <Settings className="h-4 w-4" />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Runtime Preferences</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Stored safely per environment without altering production
                            </p>
                        </div>
                    </div>
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-600 cursor-pointer"
                    >
                        <Save className="h-3.5 w-3.5" />
                        <span>{saving ? 'Saving...' : 'Save Settings'}</span>
                    </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                    <div className="space-y-1.5">
                        <label className="font-semibold text-slate-700 dark:text-slate-200">Preferred IDE Deep Links</label>
                        <select
                            value={form.editor}
                            onChange={(e) => setForm((p) => ({ ...p, editor: e.target.value }))}
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                            <option value="vscode">VS Code (vscode://)</option>
                            <option value="cursor">Cursor (cursor://)</option>
                            <option value="phpstorm">PhpStorm (phpstorm://)</option>
                            <option value="zed">Zed (zed://)</option>
                        </select>
                    </div>

                    <div className="space-y-1.5">
                        <label className="font-semibold text-slate-700 dark:text-slate-200">Deduplication Window (mins)</label>
                        <input
                            type="number"
                            min={0}
                            max={10080}
                            value={form.deduplicate_window_minutes}
                            onChange={(e) =>
                                setForm((p) => ({ ...p, deduplicate_window_minutes: Number(e.target.value || 0) }))
                            }
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                    </div>
                </div>

                <div className="space-y-1.5 text-xs">
                    <label className="font-semibold text-slate-700 dark:text-slate-200">
                        Webhook Notification URL (Slack / Discord / Lark)
                    </label>
                    <input
                        type="url"
                        value={form.webhook_url}
                        onChange={(e) => setForm((p) => ({ ...p, webhook_url: e.target.value }))}
                        placeholder="https://hooks.slack.com/services/..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                </div>

                {/* Retention & Auto-Prune */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                            <Trash2 className="h-3.5 w-3.5 text-amber-500" />
                            <span>Closed Issue & Media Retention</span>
                        </div>
                        <button
                            type="button"
                            disabled={pruning}
                            onClick={() => void handlePruneNow()}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                            <RefreshCw className={`h-3 w-3 ${pruning ? 'animate-spin' : ''}`} />
                            <span>{pruning ? 'Pruning...' : 'Prune Closed Now'}</span>
                        </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                        <div className="space-y-1">
                            <label className="text-[11px] text-slate-500 dark:text-slate-400">Delete closed reports after (days)</label>
                            <input
                                type="number"
                                min={1}
                                max={365}
                                value={form.prune_after_days}
                                onChange={(e) =>
                                    setForm((p) => ({ ...p, prune_after_days: Math.max(1, Number(e.target.value || 30)) }))
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                        </div>
                        <label className="flex items-center gap-2 pt-3 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={form.auto_prune_schedule}
                                onChange={(e) => setForm((p) => ({ ...p, auto_prune_schedule: e.target.checked }))}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                                Daily scheduled cleanup (<code>qa:prune</code>)
                            </span>
                        </label>
                    </div>
                </div>

                {/* Telemetry & Optional Watchdog */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 space-y-3 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                        <Database className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Backend Profiler & Optional Watchdog</span>
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={form.capture_sql_telemetry}
                            onChange={(e) => setForm((p) => ({ ...p, capture_sql_telemetry: e.target.checked }))}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <span>
                            <strong className="block text-slate-800 dark:text-slate-200">Capture SQL &amp; Exception Trace</strong>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                Attaches sanitized query counts, slow queries, and request logs to submitted issues.
                            </span>
                        </span>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer border-t border-slate-200 pt-2.5 dark:border-slate-800">
                        <input
                            type="checkbox"
                            checked={form.watchdog_enabled}
                            onChange={(e) => setForm((p) => ({ ...p, watchdog_enabled: e.target.checked }))}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-500"
                        />
                        <span>
                            <strong className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                                <span>Performance Watchdog Warnings</span>
                                <span className="rounded bg-slate-200 px-1.5 py-0.2 text-[9px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    Opt-In
                                </span>
                            </strong>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                Disabled by default. Enable only when actively hunting slow requests or N+1 SQL bursts.
                            </span>
                        </span>
                    </label>

                    {form.watchdog_enabled && (
                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <div className="space-y-1">
                                <label className="text-[11px] text-slate-500 dark:text-slate-400">Slow SQL total (ms)</label>
                                <input
                                    type="number"
                                    min={50}
                                    max={10000}
                                    value={form.watchdog_slow_ms}
                                    onChange={(e) =>
                                        setForm((p) => ({ ...p, watchdog_slow_ms: Number(e.target.value || 250) }))
                                    }
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] text-slate-500 dark:text-slate-400">N+1 repeat threshold</label>
                                <input
                                    type="number"
                                    min={2}
                                    max={100}
                                    value={form.watchdog_n_plus_one_threshold}
                                    onChange={(e) =>
                                        setForm((p) => ({
                                            ...p,
                                            watchdog_n_plus_one_threshold: Number(e.target.value || 5),
                                        }))
                                    }
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                            </div>
                        </div>
                    )}
                </div>
            </form>

            {/* Right Column: Health Diagnostics + Setup Onboarding */}
            <div className="lg:col-span-6 space-y-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-3.5">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                <ShieldCheck className="h-4 w-4" />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Environment Health &amp; Staging Checklist
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {passedChecks} of {health.length} readiness checks passing
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {health.map((item) => (
                            <div key={item.key} className="flex items-center justify-between gap-3 py-2.5">
                                <div>
                                    <div className="font-semibold text-slate-800 dark:text-slate-200">{item.label}</div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.detail}</div>
                                </div>
                                <span
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                        item.ok
                                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                            : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                    }`}
                                >
                                    {item.ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                                    <span>{item.ok ? 'Ready' : 'Action'}</span>
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-3.5">
                    <div className="flex items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                        <Sparkles className="h-4 w-4 text-blue-500" />
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                Onboarding &amp; Cross-Project Setup
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Copy-ready commands for staging deploys and new Laravel apps (e.g. Sanchara)
                            </p>
                        </div>
                    </div>

                    <div className="space-y-3 text-xs">
                        {snippetBlocks.map((block) => (
                            <div
                                key={block.key}
                                className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-1.5"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <div className="font-semibold text-slate-800 dark:text-slate-200">{block.title}</div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{block.subtitle}</div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleCopy(block.key, block.code)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                                    >
                                        {copiedSnippet === block.key ? (
                                            <Check className="h-3 w-3 text-emerald-500" />
                                        ) : (
                                            <Copy className="h-3 w-3" />
                                        )}
                                        <span>{copiedSnippet === block.key ? 'Copied' : 'Copy'}</span>
                                    </button>
                                </div>
                                <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800 dark:border-slate-800 dark:bg-black dark:text-zinc-200">
                                    {block.code}
                                </pre>
                            </div>
                        ))}
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-blue-700 dark:text-blue-300">
                        <Terminal className="h-3.5 w-3.5 shrink-0" />
                        <span>
                            CLI helper commands: <code>php artisan qa:list</code>, <code>qa:show</code>,{' '}
                            <code>qa:prompt</code>, <code>qa:resolve</code>, <code>qa:prune</code>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
