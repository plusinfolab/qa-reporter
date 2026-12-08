import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
    Activity,
    AlertTriangle,
    ArrowLeft,
    Bug,
    Camera,
    Check,
    CheckCircle2,
    Clock,
    Code2,
    Copy,
    Crosshair,
    ExternalLink,
    FileText,
    Filter,
    Flame,
    GitBranch,
    Globe,
    Layers,
    Lock,
    Maximize2,
    Monitor,
    Moon,
    RefreshCw,
    RotateCcw,
    Search,
    Server,
    Settings,
    Shield,
    Sun,
    Terminal,
    Trash2,
    User,
    X,
} from 'lucide-react';
import QaPinCards, { type PinMatchedCodeRecord, type PinTargetRecord } from './components/QaPinCards';
import QaSettingsView, { type QaHealthCheckItem, type QaRuntimeSettings } from './components/QaSettingsView';

interface ReporterActor {
    guard?: string | null;
    user_id?: number | null;
    name?: string | null;
    email?: string | null;
    role?: string | null;
    owner_id?: number | null;
}

interface NetworkCallRecord {
    method: string;
    url: string;
    status: number | null;
    ok: boolean;
    duration_ms: number;
    request_id?: string | null;
    error_excerpt?: string | null;
    source: string;
    timestamp: string;
    tier?: 'critical' | 'api_error' | 'background' | null;
    count?: number;
    triggered_by?: string | null;
}

interface ConsoleErrorRecord {
    level: string;
    message: string;
    timestamp: string;
    source?: string;
    tier?: 'critical' | 'api_error' | 'background' | null;
    count?: number;
    triggered_by?: string | null;
}

interface MatchedComponentRecord {
    file: string;
    line: number;
    ide_url?: string | null;
    target_index?: number;
    note?: string | null;
    selector?: string | null;
    matched_by: string;
    snippet: string;
}

interface ElementContextRecord {
    tag?: string;
    selector?: string;
    text?: string | null;
    role?: string | null;
    aria_label?: string | null;
    href?: string | null;
    bounds?: { x: number; y: number; width: number; height: number };
    react_components?: string[];
    debug_source?: { fileName?: string; lineNumber?: number; columnNumber?: number } | null;
    note?: string;
    screenshot_path?: string | null;
    control_state?: {
        disabled?: boolean;
        validation_message?: string | null;
        form_invalid_fields?: string[];
    } | null;
    targets?: Array<ElementContextRecord & { note?: string }>;
    selected_errors?: string[];
}

interface QaIssueEventRecord {
    id: number;
    event_type: string;
    actor_name?: string | null;
    actor_type?: string | null;
    from_status?: string | null;
    to_status?: string | null;
    note?: string | null;
    created_at: string;
}

interface QaIssueRecord {
    id: number;
    reference: string;
    title: string;
    description?: string | null;
    severity: string;
    status: string;
    category: string;
    environment?: string | null;
    page_url: string;
    route_name?: string | null;
    inertia_component?: string | null;
    request_id?: string | null;
    reporter_guard?: string | null;
    reporter_user_id?: number | null;
    reporter_name?: string | null;
    reporter_email?: string | null;
    reporter_role?: string | null;
    effective_owner_id?: number | null;
    reporter_ip?: string | null;
    device_summary?: string | null;
    device_context?: Record<string, unknown> | null;
    element_context?: ElementContextRecord | null;
    page_state?: Record<string, unknown> | null;
    console_errors?: ConsoleErrorRecord[] | null;
    network_calls?: NetworkCallRecord[] | null;
    server_log_excerpt?: string | null;
    screenshot_path?: string | null;
    video_path?: string | null;
    occurrence_count?: number;
    assigned_to?: string | null;
    started_by?: string | null;
    started_at?: string | null;
    resolved_by?: string | null;
    resolution_commit?: string | null;
    resolution_branch?: string | null;
    resolution_pr?: string | null;
    resolution_notes?: string | null;
    resolved_at?: string | null;
    reopened_count?: number;
    last_reopened_at?: string | null;
    created_at: string;
    events?: QaIssueEventRecord[];
}

interface SelectedBundle {
    report: QaIssueRecord;
    screenshot_url?: string | null;
    video_url?: string | null;
    agent_markdown: string;
}

interface PaginatedReports {
    data: QaIssueRecord[];
    current_page: number;
    last_page: number;
    total: number;
    prev_page_url?: string | null;
    next_page_url?: string | null;
}

interface CountsSummary {
    all: number;
    open: number;
    in_progress: number;
    resolved: number;
    verified: number;
    wont_fix: number;
    critical_open: number;
}

interface ConsoleProps {
    reports: PaginatedReports;
    counts: CountsSummary;
    filters: {
        status: string;
        severity: string;
        search: string;
    };
    selected: SelectedBundle | null;
    prefix: string;
    appName?: string;
    editor?: string;
    actor?: ReporterActor | null;
    environment: string;
    statuses: string[];
    severities: string[];
    categories?: string[];
    settings?: QaRuntimeSettings;
    health?: QaHealthCheckItem[];
    onboarding?: Record<string, string>;
}

type InspectorTab = 'overview' | 'element' | 'network' | 'logs' | 'props';

function severityBadgeClass(severity: string): string {
    switch (severity) {
        case 'critical':
            return 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400';
        case 'high':
            return 'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400';
        case 'medium':
            return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
        default:
            return 'border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300';
    }
}

function statusBadgeClass(status: string): string {
    switch (status) {
        case 'open':
            return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
        case 'in_progress':
            return 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300';
        case 'resolved':
        case 'verified':
            return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
        default:
            return 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
    }
}

function formatStatusLabel(status: string): string {
    return status.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDateTime(iso?: string | null): string {
    if (!iso) {
        return '—';
    }
    try {
        return new Date(iso).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return iso;
    }
}

function csrfToken(): string {
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

export default function QaTriageConsole({
    reports,
    counts: initialCounts,
    filters,
    selected: initialSelected,
    prefix,
    appName,
    editor,
    actor,
    environment,
    statuses,
    severities,
    settings,
    health,
    onboarding,
}: ConsoleProps) {
    const [consoleView, setConsoleView] = useState<'queue' | 'settings'>('queue');
    const [selectedBundle, setSelectedBundle] = useState<SelectedBundle | null>(initialSelected);
    const [counts, setCounts] = useState<CountsSummary>(initialCounts);
    const [reportList, setReportList] = useState<QaIssueRecord[]>(reports.data);
    const [queueTotal, setQueueTotal] = useState<number>(reports.total);
    const [searchInput, setSearchInput] = useState(filters.search || '');
    const [activeTab, setActiveTab] = useState<InspectorTab>('overview');
    const [loadingIssue, setLoadingIssue] = useState(false);

    // Resolution form state synced with selected report
    const [editStatus, setEditStatus] = useState(initialSelected?.report.status || 'open');
    const [assignedTo, setAssignedTo] = useState(initialSelected?.report.assigned_to || '');
    const [resolutionBranch, setResolutionBranch] = useState(initialSelected?.report.resolution_branch || '');
    const [resolutionCommit, setResolutionCommit] = useState(initialSelected?.report.resolution_commit || '');
    const [resolutionPr, setResolutionPr] = useState(initialSelected?.report.resolution_pr || '');
    const [resolutionNotes, setResolutionNotes] = useState(initialSelected?.report.resolution_notes || '');
    const [savingUpdate, setSavingUpdate] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [deletingReport, setDeletingReport] = useState(false);
    const [commentText, setCommentText] = useState('');
    const [savingComment, setSavingComment] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
    const [showMcpHelp, setShowMcpHelp] = useState(false);
    const [isDark, setIsDark] = useState<boolean>(false);

    useEffect(() => {
        document.title = `QA Reporter Console | ${appName || 'Application'}`;
    }, [appName]);

    useEffect(() => {
        setIsDark(document.documentElement.classList.contains('dark'));
    }, []);

    // Keep client state synchronized whenever Inertia props reload or filters change.
    useEffect(() => {
        setReportList(reports.data);
        setQueueTotal(reports.total);
    }, [reports]);

    useEffect(() => {
        setCounts(initialCounts);
    }, [initialCounts]);

    useEffect(() => {
        if (initialSelected) {
            setSelectedBundle(initialSelected);
            setEditStatus(initialSelected.report.status);
            setAssignedTo(initialSelected.report.assigned_to || '');
            setResolutionBranch(initialSelected.report.resolution_branch || '');
            setResolutionCommit(initialSelected.report.resolution_commit || '');
            setResolutionPr(initialSelected.report.resolution_pr || '');
            setResolutionNotes(initialSelected.report.resolution_notes || '');
        } else {
            setSelectedBundle(null);
        }
    }, [initialSelected]);

    useEffect(() => {
        setSearchInput(filters.search || '');
    }, [filters.search]);

    const refreshLiveQueue = async () => {
        try {
            const [statsRes, listRes] = await Promise.all([
                axios.get<{ counts: CountsSummary }>(`${prefix}/api/stats`),
                axios.get<PaginatedReports>(`${prefix}/api/reports`, {
                    params: {
                        status: filters.status,
                        severity: filters.severity,
                        search: searchInput,
                        page: reports.current_page,
                    },
                }),
            ]);
            if (statsRes.data?.counts) {
                setCounts(statsRes.data.counts);
            }
            if (Array.isArray(listRes.data?.data)) {
                setReportList(listRes.data.data);
                if (typeof listRes.data.total === 'number') {
                    setQueueTotal(listRes.data.total);
                }
            }
        } catch {
            // Silently ignore background focus refresh errors.
        }
    };

    // Auto-refresh queue when developer switches back to the QA Board tab.
    useEffect(() => {
        const onFocus = () => {
            void refreshLiveQueue();
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [filters.status, filters.severity, searchInput, reports.current_page]);

    useEffect(() => {
        if (!lightboxUrl && !showMcpHelp) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setLightboxUrl(null);
                setShowMcpHelp(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [lightboxUrl, showMcpHelp]);

    const toggleTheme = () => {
        const nextDark = !isDark;
        setIsDark(nextDark);
        if (nextDark) {
            document.documentElement.classList.add('dark');
            document.documentElement.classList.remove('theme-light', 'light');
            window.localStorage.setItem('theme', 'dark');
        } else {
            document.documentElement.classList.remove('dark');
            document.documentElement.classList.add('theme-light', 'light');
            window.localStorage.setItem('theme', 'light');
        }
    };

    const flashToast = (msg: string) => {
        setToastMessage(msg);
        window.setTimeout(() => {
            setToastMessage((prev) => (prev === msg ? null : prev));
        }, 4500);
    };

    const copyText = (key: string, text: string) => {
        void navigator.clipboard?.writeText(text);
        setCopiedKey(key);
        flashToast('Copied to clipboard.');
        window.setTimeout(() => {
            setCopiedKey((prev) => (prev === key ? null : prev));
        }, 1800);
    };

    const syncSelectedReport = (bundle: SelectedBundle) => {
        setSelectedBundle(bundle);
        setEditStatus(bundle.report.status);
        setAssignedTo(bundle.report.assigned_to || '');
        setResolutionBranch(bundle.report.resolution_branch || '');
        setResolutionCommit(bundle.report.resolution_commit || '');
        setResolutionPr(bundle.report.resolution_pr || '');
        setResolutionNotes(bundle.report.resolution_notes || '');
        setConfirmDeleteId(null);
        setLightboxUrl(null);
    };

    const applyFilterNavigation = (overrides: Partial<typeof filters>, page?: number) => {
        const next = {
            status: filters.status,
            severity: filters.severity,
            search: searchInput,
            ...overrides,
            ...(page ? { page } : {}),
        };
        const url = new URL(`${window.location.origin}${prefix}`);
        Object.entries(next).forEach(([k, v]) => {
            if (v !== undefined && v !== null && String(v) !== '') {
                url.searchParams.set(k, String(v));
            }
        });
        window.location.assign(url.toString());
    };

    const handleSelectIssue = async (reportId: number) => {
        if (selectedBundle?.report.id === reportId) {
            return;
        }
        setLoadingIssue(true);
        try {
            const res = await axios.get<SelectedBundle>(`${prefix}/api/reports/${reportId}`);
            syncSelectedReport(res.data);
            const url = new URL(window.location.href);
            url.searchParams.set('issue', String(reportId));
            window.history.replaceState({}, '', url.toString());
        } catch {
            flashToast('Could not load issue details.');
        } finally {
            setLoadingIssue(false);
        }
    };

    const handleDeleteReport = async (reportId: number) => {
        if (confirmDeleteId !== reportId) {
            setConfirmDeleteId(reportId);
            return;
        }
        setDeletingReport(true);
        try {
            const res = await axios.delete<{ status: string; reference: string; counts?: CountsSummary }>(
                `${prefix}/api/reports/${reportId}`,
                { headers: { 'X-CSRF-TOKEN': csrfToken() } },
            );
            const remaining = reportList.filter((item) => item.id !== reportId);
            setReportList(remaining);
            setQueueTotal((prev) => Math.max(0, prev - 1));
            if (res.data?.counts) {
                setCounts(res.data.counts);
            }
            setConfirmDeleteId(null);
            flashToast(`Deleted ${res.data.reference || `#${reportId}`}.`);
            if (remaining.length > 0) {
                void handleSelectIssue(remaining[0].id);
            } else {
                setSelectedBundle(null);
            }
        } catch {
            flashToast('Could not delete report.');
        } finally {
            setDeletingReport(false);
        }
    };

    const handleSaveResolution = async (event?: React.FormEvent, quickStatus?: string) => {
        if (event) {
            event.preventDefault();
        }
        if (!selectedBundle) {
            return;
        }
        const targetStatus = quickStatus || editStatus;
        setSavingUpdate(true);
        try {
            const res = await axios.patch<{
                status: string;
                report: QaIssueRecord;
                screenshot_url?: string | null;
                agent_markdown: string;
            }>(
                `${prefix}/api/reports/${selectedBundle.report.id}`,
                {
                    status: targetStatus,
                    assigned_to: assignedTo.trim() || null,
                    resolution_branch: resolutionBranch.trim() || null,
                    resolution_commit: resolutionCommit.trim() || null,
                    resolution_pr: resolutionPr.trim() || null,
                    resolution_notes: resolutionNotes.trim() || null,
                },
                {
                    headers: {
                        'X-CSRF-TOKEN': csrfToken(),
                    },
                },
            );

            const previousStatus = selectedBundle.report.status;
            const updatedBundle: SelectedBundle = {
                report: res.data.report,
                screenshot_url: res.data.screenshot_url ?? selectedBundle.screenshot_url,
                video_url: (res.data as { video_url?: string | null }).video_url ?? selectedBundle.video_url,
                agent_markdown: res.data.agent_markdown,
            };
            syncSelectedReport(updatedBundle);

            setReportList((prev) => prev.map((item) => (item.id === res.data.report.id ? res.data.report : item)));
            if (previousStatus !== res.data.report.status) {
                setCounts((prev) => {
                    const next = { ...prev };
                    if (previousStatus in next) {
                        (next as Record<string, number>)[previousStatus] = Math.max(
                            0,
                            (next as Record<string, number>)[previousStatus] - 1,
                        );
                    }
                    if (res.data.report.status in next) {
                        (next as Record<string, number>)[res.data.report.status] =
                            ((next as Record<string, number>)[res.data.report.status] || 0) + 1;
                    }
                    return next;
                });
            }
            flashToast(`Saved ${res.data.report.reference} (${formatStatusLabel(res.data.report.status)}).`);
        } catch {
            flashToast('Failed to save update.');
        } finally {
            setSavingUpdate(false);
        }
    };

    const handleReopenReport = async () => {
        if (!selectedBundle) {
            return;
        }
        setSavingUpdate(true);
        try {
            const res = await axios.post<{
                status: string;
                report: QaIssueRecord;
                screenshot_url?: string | null;
                video_url?: string | null;
                agent_markdown: string;
            }>(
                `${prefix}/api/reports/${selectedBundle.report.id}/reopen`,
                {
                    status: 'open',
                    note: resolutionNotes.trim() || undefined,
                },
                { headers: { 'X-CSRF-TOKEN': csrfToken() } },
            );

            const previousStatus = selectedBundle.report.status;
            syncSelectedReport({
                report: res.data.report,
                screenshot_url: res.data.screenshot_url ?? selectedBundle.screenshot_url,
                video_url: res.data.video_url ?? selectedBundle.video_url,
                agent_markdown: res.data.agent_markdown,
            });
            setReportList((prev) => prev.map((item) => (item.id === res.data.report.id ? res.data.report : item)));
            if (previousStatus !== res.data.report.status) {
                setCounts((prev) => {
                    const next = { ...prev };
                    if (previousStatus in next) {
                        (next as Record<string, number>)[previousStatus] = Math.max(
                            0,
                            (next as Record<string, number>)[previousStatus] - 1,
                        );
                    }
                    next.open = (next.open || 0) + 1;
                    return next;
                });
            }
            flashToast(`Reopened ${res.data.report.reference}.`);
        } catch {
            flashToast('Failed to reopen report.');
        } finally {
            setSavingUpdate(false);
        }
    };

    const handlePostComment = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!selectedBundle || commentText.trim().length < 2) {
            return;
        }
        setSavingComment(true);
        try {
            const res = await axios.post<{ events?: QaIssueEventRecord[] }>(
                `${prefix}/api/reports/${selectedBundle.report.id}/comment`,
                { comment: commentText.trim() },
                { headers: { 'X-CSRF-TOKEN': csrfToken() } },
            );
            setSelectedBundle((prev) =>
                prev
                    ? {
                          ...prev,
                          report: {
                              ...prev.report,
                              events: res.data.events ?? prev.report.events,
                          },
                      }
                    : prev,
            );
            setCommentText('');
            flashToast('Comment posted.');
        } catch {
            flashToast('Could not post comment.');
        } finally {
            setSavingComment(false);
        }
    };

    const selectedReport = selectedBundle?.report ?? null;
    const networkCalls = useMemo(() => selectedReport?.network_calls ?? [], [selectedReport]);
    const failedCallsCount = useMemo(
        () => networkCalls.filter((c) => !c.ok || (c.status ?? 0) >= 400).length,
        [networkCalls],
    );
    const consoleErrors = useMemo(() => selectedReport?.console_errors ?? [], [selectedReport]);
    const deviceCtx = (selectedReport?.device_context || {}) as Record<string, unknown>;
    const breadcrumbs = (Array.isArray(deviceCtx.breadcrumbs) ? deviceCtx.breadcrumbs : []) as Array<{
        type: string;
        label: string;
        path?: string | null;
        timestamp?: string;
    }>;
    const backendTrace = (
        selectedReport?.page_state && typeof selectedReport.page_state === 'object'
            ? (selectedReport.page_state as Record<string, unknown>).backend_trace
            : null
    ) as {
        query_count?: number;
        total_query_ms?: number;
        n_plus_one_warnings?: Array<{ count: number; sql: string }>;
        watchdog_alerts?: Array<{ type?: string; message?: string; count?: number; time_ms?: number; sql?: string }>;
        notable_queries?: Array<{ sql: string; time_ms: number; slow?: boolean }>;
        exceptions?: Array<{ level: string; message: string }>;
    } | null;

    const overviewSourceContext = (
        selectedReport?.page_state && typeof selectedReport.page_state === 'object'
            ? (selectedReport.page_state as {
                  source_context?: {
                      frontend_page?: string | null;
                      frontend_page_ide_url?: string | null;
                      frontend_layout?: string | null;
                      debug_source?: string | null;
                      matched_component?: PinMatchedCodeRecord | null;
                      matched_components?: PinMatchedCodeRecord[];
                      backend_controller?: {
                          file: string;
                          start_line: number;
                          end_line: number;
                          ide_url?: string | null;
                          action: string;
                      } | null;
                  };
              }).source_context
            : undefined
    );
    const overviewMatchedComponents: PinMatchedCodeRecord[] =
        overviewSourceContext?.matched_components && overviewSourceContext.matched_components.length > 0
            ? overviewSourceContext.matched_components
            : overviewSourceContext?.matched_component
              ? [overviewSourceContext.matched_component]
              : [];
    const pickedTargetsList: PinTargetRecord[] = useMemo(() => {
        if (!selectedReport?.element_context) {
            return [];
        }
        const rawTargets = selectedReport.element_context.targets;
        if (Array.isArray(rawTargets) && rawTargets.length > 0) {
            return rawTargets;
        }
        if (selectedReport.element_context.selector || selectedReport.element_context.screenshot_path) {
            return [selectedReport.element_context];
        }
        return [];
    }, [selectedReport]);
    const firstCropPath = pickedTargetsList.find((t) => Boolean(t.screenshot_path))?.screenshot_path ?? null;
    const hasDistinctFullScreenshot = Boolean(
        selectedBundle?.screenshot_url &&
            (pickedTargetsList.length === 0 ||
                (selectedReport?.screenshot_path && selectedReport.screenshot_path !== firstCropPath)),
    );
    const logsAlertCount =
        (backendTrace?.exceptions?.length ?? 0) +
        (backendTrace?.n_plus_one_warnings?.length ?? 0) +
        (backendTrace?.watchdog_alerts?.length ?? 0);

    const statusTabs = [
        { key: 'all', label: 'All', count: counts.all },
        { key: 'open', label: 'Open', count: counts.open },
        { key: 'in_progress', label: 'In Progress', count: counts.in_progress },
        { key: 'resolved', label: 'Resolved', count: counts.resolved },
        { key: 'verified', label: 'Verified', count: counts.verified },
        { key: 'wont_fix', label: 'Wont Fix', count: counts.wont_fix },
    ];

    return (
        <>
            <style>{`
                .qa-console-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
                .qa-console-scroll::-webkit-scrollbar-track { background: transparent; }
                .qa-console-scroll::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.35); border-radius: 9999px; }
                .qa-console-scroll::-webkit-scrollbar-thumb:hover { background: rgba(148, 163, 184, 0.55); }
            `}</style>
            <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0c0f16] dark:text-slate-100">
                {/* Toast Notification */}
                {toastMessage && (
                    <div
                        role="status"
                        data-qa-toast="true"
                        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100"
                    >
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        <span>{toastMessage}</span>
                    </div>
                )}

                {/* Sticky Compact Topbar */}
                <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-[#111520]/95">
                    <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-5">
                        <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm dark:bg-blue-600">
                                <Bug className="h-4 w-4" />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-sm font-bold tracking-tight sm:text-base">QA Reporter Console</h1>
                                <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                                    {environment}
                                </span>
                                {counts.critical_open > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setConsoleView('queue');
                                            applyFilterNavigation({ status: 'open', severity: 'critical' });
                                        }}
                                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400 cursor-pointer"
                                    >
                                        <Flame className="h-3 w-3" />
                                        <span>{counts.critical_open} critical/high</span>
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                                <button
                                    type="button"
                                    onClick={() => setConsoleView('queue')}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                                        consoleView === 'queue'
                                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                    }`}
                                >
                                    <Bug className="h-3.5 w-3.5" />
                                    <span>Queue</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConsoleView('settings')}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                                        consoleView === 'settings'
                                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                    }`}
                                >
                                    <Settings className="h-3.5 w-3.5" />
                                    <span>Setup &amp; Settings</span>
                                </button>
                            </div>
                            {actor && (
                                <span className="hidden xl:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                                    <User className="h-3 w-3" />
                                    <strong className="text-slate-900 dark:text-white">{actor.name || actor.email}</strong>
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowMcpHelp(true)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <Terminal className="h-3.5 w-3.5 text-blue-500" />
                                <span>CLI / MCP</span>
                            </button>
                            <button
                                type="button"
                                onClick={toggleTheme}
                                title="Toggle light / dark theme"
                                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                            </button>
                            <a
                                href="/"
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                            >
                                <ArrowLeft className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Back to App</span>
                            </a>
                            <button
                                type="button"
                                onClick={() => {
                                    void axios.post(`${prefix}/logout`, {}, { headers: { 'X-CSRF-TOKEN': csrfToken() } }).finally(() => {
                                        window.location.assign(`${prefix}/login`);
                                    });
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                            >
                                <Lock className="h-3.5 w-3.5" />
                                <span>Lock</span>
                            </button>
                        </div>
                    </div>
                </header>

                <main className="mx-auto flex max-w-[1600px] flex-col gap-3.5 px-4 py-3.5 sm:px-5">
                    {consoleView === 'settings' ? (
                        <QaSettingsView
                            prefix={prefix}
                            csrfToken={csrfToken()}
                            initialSettings={
                                settings ?? {
                                    editor: editor || 'vscode',
                                    prune_after_days: 30,
                                    auto_prune_schedule: true,
                                    deduplicate_window_minutes: 0,
                                    capture_sql_telemetry: true,
                                    watchdog_enabled: false,
                                    watchdog_slow_ms: 250,
                                    watchdog_n_plus_one_threshold: 5,
                                    webhook_url: '',
                                }
                            }
                            initialHealth={health ?? []}
                            onboarding={onboarding ?? {}}
                            onToast={flashToast}
                            onCountsUpdated={(updated) => setCounts(updated as unknown as CountsSummary)}
                        />
                    ) : (
                        <>
                    {/* Sleek 1-Line Status Tabs + Search Command Bar */}
                    <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm dark:border-slate-800 dark:bg-[#141926] xl:flex-row xl:items-center xl:justify-between">
                        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                            {statusTabs.map((tab) => {
                                const isActive = (filters.status || 'open') === tab.key;
                                return (
                                    <button
                                        key={tab.key}
                                        type="button"
                                        onClick={() => applyFilterNavigation({ status: tab.key })}
                                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer ${
                                            isActive
                                                ? 'bg-slate-900 text-white shadow-xs dark:bg-blue-600 dark:text-white'
                                                : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                                        }`}
                                    >
                                        <span>{tab.label}</span>
                                        <span
                                            className={`rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                                isActive
                                                    ? 'bg-white/20 text-white'
                                                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                            }`}
                                        >
                                            {tab.count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                applyFilterNavigation({ search: searchInput });
                            }}
                            className="flex flex-wrap items-center gap-1.5"
                        >
                            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchInput}
                                    onChange={(e) => setSearchInput(e.target.value)}
                                    placeholder="Search ref, title, component..."
                                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                            </div>
                            <select
                                value={filters.severity || 'all'}
                                onChange={(e) => applyFilterNavigation({ severity: e.target.value })}
                                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                                <option value="all">All Severities</option>
                                {severities.map((sev) => (
                                    <option key={sev} value={sev}>
                                        {formatStatusLabel(sev)}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="submit"
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-blue-600 dark:text-white cursor-pointer"
                            >
                                <Filter className="h-3.5 w-3.5" />
                                <span>Apply</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => void refreshLiveQueue()}
                                title="Reload queue"
                                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                        </form>
                    </section>

                    {/* Master-Detail Triage Workbench */}
                    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                        {/* Left Queue Column */}
                        <div className="lg:col-span-4 xl:col-span-3 flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden dark:border-slate-800 dark:bg-[#141926] lg:self-start lg:sticky lg:top-16">
                            <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Queue ({queueTotal})
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {reports.current_page}/{Math.max(1, reports.last_page)}
                                </span>
                            </div>

                            {reportList.length === 0 ? (
                                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                        <CheckCircle2 className="h-5 w-5" />
                                    </div>
                                    <p className="mt-2.5 text-sm font-semibold">No matching QA issues</p>
                                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                        Switch status tab or clear search filters.
                                    </p>
                                </div>
                            ) : (
                                <div className="qa-console-scroll max-h-[calc(100vh-12rem)] divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                                    {reportList.map((item) => {
                                        const active = selectedReport?.id === item.id;
                                        const itemTargetsCount =
                                            item.element_context?.targets && item.element_context.targets.length > 0
                                                ? item.element_context.targets.length
                                                : item.element_context?.selector || item.element_context?.screenshot_path
                                                  ? 1
                                                  : 0;
                                        const hasScreenshot = Boolean(
                                            item.screenshot_path ||
                                                item.element_context?.screenshot_path ||
                                                item.element_context?.targets?.some((t) => Boolean(t.screenshot_path)),
                                        );
                                        const errCount =
                                            (item.console_errors?.length ?? 0) +
                                            (item.network_calls?.filter((c) => !c.ok || (c.status ?? 0) >= 400).length ?? 0);

                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => void handleSelectIssue(item.id)}
                                                className={`block w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                                                    active
                                                        ? 'bg-blue-50/80 border-l-[3px] border-l-blue-600 dark:bg-blue-950/35'
                                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-[3px] border-l-transparent'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-1.5">
                                                    <span className="font-mono text-[11px] font-bold text-blue-600 dark:text-blue-400">
                                                        {item.reference}
                                                    </span>
                                                    <div className="flex items-center gap-1">
                                                        <span
                                                            className={`rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${severityBadgeClass(item.severity)}`}
                                                        >
                                                            {item.severity}
                                                        </span>
                                                        <span
                                                            className={`rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${statusBadgeClass(item.status)}`}
                                                        >
                                                            {formatStatusLabel(item.status)}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="mt-1 line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900 dark:text-white">
                                                    {item.title}
                                                </div>
                                                <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                                                    <span className="truncate font-mono">
                                                        {item.inertia_component || item.route_name || item.page_url}
                                                    </span>
                                                    <div className="flex shrink-0 items-center gap-1.5">
                                                        {itemTargetsCount > 0 && (
                                                            <span
                                                                title={`${itemTargetsCount} pinned element(s)`}
                                                                className="inline-flex items-center gap-0.5 rounded bg-emerald-500/10 px-1 py-0.2 font-semibold text-emerald-700 dark:text-emerald-400"
                                                            >
                                                                <Crosshair className="h-2.5 w-2.5" />
                                                                {itemTargetsCount}
                                                            </span>
                                                        )}
                                                        {hasScreenshot && (
                                                            <span title="Screenshot / crop attached" className="text-sky-600 dark:text-sky-400">
                                                                <Camera className="h-3 w-3" />
                                                            </span>
                                                        )}
                                                        {errCount > 0 && (
                                                            <span
                                                                title={`${errCount} console/network error(s)`}
                                                                className="inline-flex items-center gap-0.5 rounded bg-rose-500/10 px-1 py-0.2 font-semibold text-rose-600 dark:text-rose-400"
                                                            >
                                                                <AlertTriangle className="h-2.5 w-2.5" />
                                                                {errCount}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-400 dark:text-slate-500">
                                                    <span className="truncate">
                                                        {item.reporter_name || 'Guest'} · {item.reporter_guard || 'guest'}
                                                    </span>
                                                    <span className="shrink-0">{formatDateTime(item.created_at)}</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {reports.last_page > 1 && (
                                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                                    <button
                                        type="button"
                                        disabled={reports.current_page <= 1}
                                        onClick={() => applyFilterNavigation({}, reports.current_page - 1)}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 cursor-pointer"
                                    >
                                        Prev
                                    </button>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {reports.current_page} of {reports.last_page}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={reports.current_page >= reports.last_page}
                                        onClick={() => applyFilterNavigation({}, reports.current_page + 1)}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 cursor-pointer"
                                    >
                                        Next
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Right Inspector Column */}
                        <div className="lg:col-span-8 xl:col-span-9 flex flex-col gap-3.5">
                            {!selectedReport ? (
                                <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#141926]">
                                    <Shield className="h-9 w-9 text-slate-400" />
                                    <h2 className="mt-3 text-base font-bold">Select an issue to inspect</h2>
                                    <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                                        Pinned DOM targets, element crops, source files, failing API calls, and Laravel logs appear here.
                                    </p>
                                </div>
                            ) : (
                                <div className={`space-y-3.5 transition-opacity ${loadingIssue ? 'opacity-60' : 'opacity-100'}`}>
                                    {/* Compact Hero Card + 1-Row Slim Metadata Strip */}
                                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div className="min-w-0 flex-1 space-y-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="rounded-md bg-blue-500/10 px-2 py-0.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                                                        {selectedReport.reference}
                                                    </span>
                                                    <span
                                                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${severityBadgeClass(selectedReport.severity)}`}
                                                    >
                                                        {selectedReport.severity}
                                                    </span>
                                                    <span
                                                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(selectedReport.status)}`}
                                                    >
                                                        {formatStatusLabel(selectedReport.status)}
                                                    </span>
                                                    {(selectedReport.occurrence_count ?? 1) > 1 && (
                                                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                                            ×{selectedReport.occurrence_count} seen
                                                        </span>
                                                    )}
                                                    {(selectedReport.reopened_count ?? 0) > 0 && (
                                                        <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                                            ×{selectedReport.reopened_count} reopened
                                                        </span>
                                                    )}
                                                </div>
                                                <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                                                    {selectedReport.title}
                                                </h2>
                                                <a
                                                    href={selectedReport.page_url}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                                                >
                                                    <Globe className="h-3 w-3 shrink-0" />
                                                    <span className="truncate">{selectedReport.page_url}</span>
                                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                                </a>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {selectedReport.status !== 'resolved' && selectedReport.status !== 'verified' ? (
                                                    <button
                                                        type="button"
                                                        disabled={savingUpdate}
                                                        onClick={() => void handleSaveResolution(undefined, 'resolved')}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                                    >
                                                        <Check className="h-3.5 w-3.5" />
                                                        <span>Mark Resolved</span>
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={savingUpdate}
                                                        onClick={() => void handleReopenReport()}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5" />
                                                        <span>Reopen</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => copyText('prompt', selectedBundle!.agent_markdown)}
                                                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-blue-600 dark:text-white cursor-pointer"
                                                >
                                                    {copiedKey === 'prompt' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                                    <span>{copiedKey === 'prompt' ? 'Copied Prompt!' : 'Copy Agent Prompt'}</span>
                                                </button>
                                                <a
                                                    href={`${prefix}/reports/${selectedReport.id}/prompt`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                                                >
                                                    <FileText className="h-3.5 w-3.5" />
                                                    <span>Raw .md</span>
                                                </a>
                                                <button
                                                    type="button"
                                                    disabled={deletingReport}
                                                    onClick={() => void handleDeleteReport(selectedReport.id)}
                                                    onBlur={() => setConfirmDeleteId(null)}
                                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                                                        confirmDeleteId === selectedReport.id
                                                            ? 'border-rose-500 bg-rose-600 text-white hover:bg-rose-500'
                                                            : 'border-slate-200 bg-white text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30'
                                                    }`}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    <span>{confirmDeleteId === selectedReport.id ? 'Confirm Delete' : 'Delete'}</span>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Slim 1-Row Inline Metadata Strip */}
                                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
                                            <span className="inline-flex items-center gap-1.5" title={selectedReport.reporter_email || 'Guest'}>
                                                <User className="h-3 w-3 shrink-0 text-slate-400" />
                                                <strong className="text-slate-900 dark:text-white">
                                                    {selectedReport.reporter_name || 'Guest Reporter'}
                                                </strong>
                                                <span className="text-slate-400">
                                                    ({selectedReport.reporter_guard || 'guest'}
                                                    {selectedReport.reporter_role ? `/${selectedReport.reporter_role}` : ''})
                                                </span>
                                            </span>
                                            <span className="inline-flex items-center gap-1.5">
                                                <Monitor className="h-3 w-3 shrink-0 text-slate-400" />
                                                <span>{selectedReport.device_summary || 'Unknown Device'}</span>
                                                {selectedReport.reporter_ip && (
                                                    <span className="font-mono text-slate-400">· {selectedReport.reporter_ip}</span>
                                                )}
                                            </span>
                                            <span className="inline-flex min-w-0 items-center gap-1.5">
                                                <Code2 className="h-3 w-3 shrink-0 text-slate-400" />
                                                <span className="truncate font-mono text-slate-900 dark:text-slate-100">
                                                    {selectedReport.inertia_component || selectedReport.route_name || '—'}
                                                </span>
                                                {selectedReport.request_id && (
                                                    <span className="hidden sm:inline font-mono text-[10px] text-slate-400">
                                                        [{selectedReport.request_id.slice(0, 8)}]
                                                    </span>
                                                )}
                                            </span>
                                            <span className="inline-flex items-center gap-1.5">
                                                <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                                                <span>
                                                    {selectedReport.resolved_at
                                                        ? `Resolved ${formatDateTime(selectedReport.resolved_at)}${selectedReport.resolved_by ? ` by ${selectedReport.resolved_by}` : ''}`
                                                        : `Logged ${formatDateTime(selectedReport.created_at)}`}
                                                </span>
                                                {selectedReport.assigned_to && (
                                                    <span className="rounded bg-blue-500/10 px-1.5 py-0.2 font-medium text-blue-600 dark:text-blue-400">
                                                        @{selectedReport.assigned_to}
                                                    </span>
                                                )}
                                                {selectedReport.resolution_branch && (
                                                    <span className="inline-flex items-center gap-1 rounded bg-slate-200/70 px-1.5 py-0.2 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                        <GitBranch className="h-2.5 w-2.5" />
                                                        {selectedReport.resolution_branch}
                                                    </span>
                                                )}
                                                {(selectedReport.resolution_pr || selectedReport.resolution_commit) && (
                                                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.2 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                                                        {[selectedReport.resolution_pr, selectedReport.resolution_commit].filter(Boolean).join(' @ ')}
                                                    </span>
                                                )}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Minimal Diagnostics Tab Switcher */}
                                    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
                                        {(
                                            [
                                                {
                                                    id: 'overview',
                                                    label: 'Overview & Pins',
                                                    icon: Layers,
                                                    badge: pickedTargetsList.length > 0 ? `${pickedTargetsList.length}` : null,
                                                },
                                                {
                                                    id: 'element',
                                                    label: 'Code Files & Target',
                                                    icon: Code2,
                                                    badge:
                                                        overviewMatchedComponents[0]?.file?.split('/').pop() ||
                                                        overviewSourceContext?.frontend_page?.split('/').pop() ||
                                                        (selectedReport.element_context?.react_components?.[0]
                                                            ? `<${selectedReport.element_context.react_components[0]}>`
                                                            : null),
                                                },
                                                {
                                                    id: 'network',
                                                    label: `Network & Console (${networkCalls.length}/${consoleErrors.length})`,
                                                    icon: Activity,
                                                    alert: failedCallsCount + consoleErrors.length > 0,
                                                },
                                                {
                                                    id: 'logs',
                                                    label: 'Logs & SQL',
                                                    icon: Server,
                                                    alert: logsAlertCount > 0,
                                                },
                                                {
                                                    id: 'props',
                                                    label: `Props & Audit (${selectedReport.events?.length || 0})`,
                                                    icon: FileText,
                                                },
                                            ] as Array<{
                                                id: InspectorTab;
                                                label: string;
                                                icon: React.ComponentType<{ className?: string }>;
                                                badge?: string | null;
                                                alert?: boolean;
                                            }>
                                        ).map((tab) => {
                                            const Icon = tab.icon;
                                            const active = activeTab === tab.id;
                                            return (
                                                <button
                                                    key={tab.id}
                                                    type="button"
                                                    onClick={() => setActiveTab(tab.id)}
                                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                                                        active
                                                            ? 'bg-slate-900 text-white shadow-xs dark:bg-blue-600 dark:text-white'
                                                            : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                                                    }`}
                                                >
                                                    <Icon className="h-3.5 w-3.5" />
                                                    <span>{tab.label}</span>
                                                    {tab.badge && (
                                                        <span
                                                            className={`rounded px-1.5 py-0.2 font-mono text-[10px] ${
                                                                active ? 'bg-white/20 text-white' : 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
                                                            }`}
                                                        >
                                                            {tab.badge}
                                                        </span>
                                                    )}
                                                    {tab.alert && !active && <span className="h-2 w-2 rounded-full bg-rose-500" />}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Tab Panel: Overview & Pins */}
                                    {activeTab === 'overview' && (
                                        <div className="space-y-3.5">
                                            {/* Unified Pin & Crop Cards (First-Class Triage) */}
                                            {(pickedTargetsList.length > 0 || overviewMatchedComponents.length > 0) && (
                                                <QaPinCards
                                                    reportId={selectedReport.id}
                                                    prefix={prefix}
                                                    targets={pickedTargetsList}
                                                    matchedComponents={overviewMatchedComponents}
                                                    copiedKey={copiedKey}
                                                    onCopy={copyText}
                                                    onZoomImage={(url) => setLightboxUrl(url)}
                                                />
                                            )}

                                            {/* Description & Reproduction Notes */}
                                            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Description & Reproduction Notes
                                                </h3>
                                                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                                                    {selectedReport.description || 'No extra reproduction notes provided.'}
                                                </p>
                                            </div>

                                            {/* Full Page Screenshot (only rendered when distinct from Target #1 crop) */}
                                            {hasDistinctFullScreenshot && selectedBundle?.screenshot_url && (
                                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                    <div className="mb-2.5 flex items-center justify-between gap-2">
                                                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                            Full Page Screenshot
                                                        </h3>
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => setLightboxUrl(selectedBundle.screenshot_url || null)}
                                                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                                            >
                                                                <Maximize2 className="h-3 w-3" />
                                                                <span>Zoom</span>
                                                            </button>
                                                            <a
                                                                href={selectedBundle.screenshot_url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                                                            >
                                                                <ExternalLink className="h-3 w-3" />
                                                                <span>Open</span>
                                                            </a>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setLightboxUrl(selectedBundle.screenshot_url || null)}
                                                        className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950 cursor-zoom-in"
                                                    >
                                                        <img
                                                            src={selectedBundle.screenshot_url}
                                                            alt="Full Page QA Screenshot"
                                                            className="max-h-[420px] w-full object-contain"
                                                        />
                                                    </button>
                                                </div>
                                            )}

                                            {selectedBundle?.video_url && (
                                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                    <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        Captured Screen Recording Clip
                                                    </h3>
                                                    <video
                                                        src={selectedBundle.video_url}
                                                        controls
                                                        className="max-h-[420px] w-full rounded-lg border border-slate-200 bg-black dark:border-slate-800"
                                                    />
                                                </div>
                                            )}

                                            {/* Compact Primary Entry Strip */}
                                            {(overviewSourceContext?.frontend_page || overviewSourceContext?.backend_controller) && (
                                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#141926]">
                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px]">
                                                        {overviewSourceContext.frontend_page && (
                                                            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                                                <span className="font-sans text-[10px] font-bold uppercase text-slate-400">Page</span>
                                                                <span>{overviewSourceContext.frontend_page}</span>
                                                            </span>
                                                        )}
                                                        {overviewSourceContext.backend_controller && (
                                                            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                                                <span className="font-sans text-[10px] font-bold uppercase text-slate-400">Controller</span>
                                                                <span>
                                                                    {overviewSourceContext.backend_controller.file}:{overviewSourceContext.backend_controller.start_line}
                                                                </span>
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="flex items-center gap-1.5">
                                                        {(overviewSourceContext.frontend_page_ide_url ||
                                                            overviewSourceContext.backend_controller?.ide_url) && (
                                                            <a
                                                                href={
                                                                    overviewMatchedComponents[0]?.ide_url ||
                                                                    overviewSourceContext.frontend_page_ide_url ||
                                                                    overviewSourceContext.backend_controller?.ide_url ||
                                                                    '#'
                                                                }
                                                                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500"
                                                            >
                                                                <ExternalLink className="h-3 w-3" />
                                                                <span>Open IDE</span>
                                                            </a>
                                                        )}
                                                        {(overviewSourceContext.debug_source ||
                                                            overviewSourceContext.frontend_page ||
                                                            overviewSourceContext.backend_controller?.file) && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    copyText(
                                                                        'primary-code',
                                                                        overviewSourceContext.debug_source ||
                                                                            overviewSourceContext.frontend_page ||
                                                                            overviewSourceContext.backend_controller!.file,
                                                                    )
                                                                }
                                                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                                                            >
                                                                {copiedKey === 'primary-code' ? (
                                                                    <Check className="h-3 w-3 text-emerald-500" />
                                                                ) : (
                                                                    <Copy className="h-3 w-3" />
                                                                )}
                                                                <span>Copy Primary File</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Resolution & Accountability Form */}
                                            <form
                                                onSubmit={(e) => void handleSaveResolution(e)}
                                                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-3"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        Status &amp; Lifecycle Audit
                                                    </h3>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {selectedReport.started_by && (
                                                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                                                                Started: {selectedReport.started_by}
                                                            </span>
                                                        )}
                                                        {selectedReport.resolution_branch && (
                                                            <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                                                                <GitBranch className="h-2.5 w-2.5" />
                                                                {selectedReport.resolution_branch}
                                                            </span>
                                                        )}
                                                        {selectedReport.resolution_commit && (
                                                            <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                                                                {selectedReport.resolution_commit}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Status</label>
                                                        <select
                                                            value={editStatus}
                                                            onChange={(e) => setEditStatus(e.target.value)}
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                        >
                                                            {statuses.map((st) => (
                                                                <option key={st} value={st}>
                                                                    {formatStatusLabel(st)}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Assigned To</label>
                                                        <input
                                                            type="text"
                                                            value={assignedTo}
                                                            onChange={(e) => setAssignedTo(e.target.value)}
                                                            placeholder="Dev / Agent name"
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Git Branch</label>
                                                        <input
                                                            type="text"
                                                            value={resolutionBranch}
                                                            onChange={(e) => setResolutionBranch(e.target.value)}
                                                            placeholder="e.g. fix/qa-0005"
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Commit SHA</label>
                                                        <input
                                                            type="text"
                                                            value={resolutionCommit}
                                                            onChange={(e) => setResolutionCommit(e.target.value)}
                                                            placeholder="e.g. 2f8d19be3"
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">PR Ref</label>
                                                        <input
                                                            type="text"
                                                            value={resolutionPr}
                                                            onChange={(e) => setResolutionPr(e.target.value)}
                                                            placeholder="e.g. PR #2268"
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Resolution Notes</label>
                                                    <textarea
                                                        rows={2}
                                                        value={resolutionNotes}
                                                        onChange={(e) => setResolutionNotes(e.target.value)}
                                                        placeholder="Root cause, fix summary, or verification notes..."
                                                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                    />
                                                </div>

                                                <div className="flex justify-end">
                                                    <button
                                                        type="submit"
                                                        disabled={savingUpdate}
                                                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-600 dark:text-white cursor-pointer"
                                                    >
                                                        <Check className="h-3.5 w-3.5" />
                                                        <span>{savingUpdate ? 'Saving...' : 'Save Resolution Update'}</span>
                                                    </button>
                                                </div>
                                            </form>
                                        </div>
                                    )}

                                    {/* Tab Panel: Code Files, Line Matches & Element Target */}
                                    {activeTab === 'element' && (
                                        <div className="space-y-4">
                                            {(() => {
                                                const srcCtx = (selectedReport.page_state as {
                                                    source_context?: {
                                                        frontend_page?: string | null;
                                                        frontend_layout?: string | null;
                                                        debug_source?: string | null;
                                                        matched_component?: MatchedComponentRecord | null;
                                                        matched_components?: MatchedComponentRecord[];
                                                        related_components?: string[];
                                                        backend_controller?: { file: string; start_line: number; end_line: number; action: string } | null;
                                                        form_requests?: string[];
                                                    };
                                                } | null)?.source_context;
                                                if (!srcCtx) {
                                                    return null;
                                                }
                                                const matchedComponents: MatchedComponentRecord[] = srcCtx.matched_components && srcCtx.matched_components.length > 0
                                                    ? srcCtx.matched_components
                                                    : (srcCtx.matched_component ? [srcCtx.matched_component] : []);
                                                return (
                                                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-4">
                                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                            Resolved Editor Source Paths
                                                        </h3>
                                                        {matchedComponents.map((matchItem, idx) => (
                                                            <div key={`${matchItem.file}-${matchItem.line}-${idx}`} className="space-y-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                                                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        {matchedComponents.length > 1 && (
                                                                            <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                                                                                #{matchItem.target_index ?? idx + 1}
                                                                            </span>
                                                                        )}
                                                                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                                                            {matchItem.file}:{matchItem.line}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                                                            Matched via {matchItem.matched_by}
                                                                        </span>
                                                                        {matchItem.ide_url && (
                                                                            <a
                                                                                href={matchItem.ide_url}
                                                                                className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-500"
                                                                            >
                                                                                <ExternalLink className="h-3 w-3" />
                                                                                <span>Open</span>
                                                                            </a>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                {matchItem.note && (
                                                                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                                                        Note: {matchItem.note}
                                                                    </div>
                                                                )}
                                                                <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-[11px] text-slate-100">
                                                                    {matchItem.snippet}
                                                                </pre>
                                                            </div>
                                                        ))}
                                                        {srcCtx.related_components && srcCtx.related_components.length > 0 && (
                                                            <div>
                                                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                                    Selected &amp; Related Component Files
                                                                </div>
                                                                <div className="mt-2 flex flex-wrap gap-1.5">
                                                                    {srcCtx.related_components.map((filePath) => (
                                                                        <button
                                                                            key={filePath}
                                                                            type="button"
                                                                            onClick={() => copyText(filePath, filePath)}
                                                                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                                                                        >
                                                                            {filePath}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-4">
                                            {!selectedReport.element_context || Object.keys(selectedReport.element_context).length === 0 ? (
                                                <p className="text-sm text-slate-500 dark:text-slate-400">
                                                    No specific DOM element was picked for this report (general page report).
                                                </p>
                                            ) : (
                                                <>
                                                    {selectedReport.element_context.selected_errors && selectedReport.element_context.selected_errors.length > 0 && (
                                                        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 space-y-1.5">
                                                            <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                                                                Reporter-Attached Errors ({selectedReport.element_context.selected_errors.length})
                                                            </div>
                                                            <ul className="space-y-1 font-mono text-xs text-rose-800 dark:text-rose-200">
                                                                {selectedReport.element_context.selected_errors.map((errLine, errIdx) => (
                                                                    <li key={`${errLine}-${errIdx}`} className="break-all">• {errLine}</li>
                                                                ))}
                                                            </ul>
                                                        </div>
                                                    )}

                                                    {selectedReport.element_context.targets && selectedReport.element_context.targets.length > 0 ? (
                                                        <div className="space-y-3">
                                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                                Picked Elements ({selectedReport.element_context.targets.length})
                                                            </div>
                                                            <div className="space-y-2.5">
                                                                {selectedReport.element_context.targets.map((targetItem, tIdx) => (
                                                                    <div
                                                                        key={`${targetItem.selector ?? 'target'}-${tIdx}`}
                                                                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60 space-y-2"
                                                                    >
                                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                                            <div className="flex flex-wrap items-center gap-2">
                                                                                <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                                                                    #{tIdx + 1}
                                                                                </span>
                                                                                <span className="rounded-lg bg-blue-500/10 px-2 py-0.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                                                                                    &lt;{targetItem.tag ?? 'element'}&gt;
                                                                                </span>
                                                                                {targetItem.bounds && (
                                                                                    <span className="rounded-lg bg-slate-200/70 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                                                        {targetItem.bounds.width}×{targetItem.bounds.height}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            {targetItem.selector && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => copyText(`selector-${tIdx}`, targetItem.selector!)}
                                                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800 cursor-pointer"
                                                                                >
                                                                                    {copiedKey === `selector-${tIdx}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                                                                    <span>Copy Selector</span>
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                        {targetItem.note && (
                                                                            <div className="rounded-lg border border-blue-500/20 bg-blue-500/10 px-2.5 py-1.5 text-xs font-medium text-blue-800 dark:text-blue-200">
                                                                                Note: {targetItem.note}
                                                                            </div>
                                                                        )}
                                                                        {targetItem.screenshot_path && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setLightboxUrl(
                                                                                        `${prefix}/reports/${selectedReport.id}/target-screenshot/${tIdx}`,
                                                                                    )
                                                                                }
                                                                                className="block overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-950 cursor-zoom-in"
                                                                            >
                                                                                <img
                                                                                    src={`${prefix}/reports/${selectedReport.id}/target-screenshot/${tIdx}`}
                                                                                    alt={`Target #${tIdx + 1} snapshot`}
                                                                                    className="max-h-36 w-auto object-contain"
                                                                                />
                                                                            </button>
                                                                        )}
                                                                        {targetItem.control_state && (
                                                                            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                                                                                {targetItem.control_state.disabled && (
                                                                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                                                                                        disabled
                                                                                    </span>
                                                                                )}
                                                                                {targetItem.control_state.validation_message && (
                                                                                    <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-700 dark:text-rose-300">
                                                                                        validation: {targetItem.control_state.validation_message}
                                                                                    </span>
                                                                                )}
                                                                                {targetItem.control_state.form_invalid_fields &&
                                                                                    targetItem.control_state.form_invalid_fields.length > 0 && (
                                                                                        <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-rose-600 dark:text-rose-400">
                                                                                            invalid fields: {targetItem.control_state.form_invalid_fields.join(', ')}
                                                                                        </span>
                                                                                    )}
                                                                            </div>
                                                                        )}
                                                                        {targetItem.selector && (
                                                                            <div className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-400">
                                                                                {targetItem.selector}
                                                                            </div>
                                                                        )}
                                                                        {targetItem.react_components && targetItem.react_components.length > 0 && (
                                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                                {targetItem.react_components.map((comp, cIdx) => (
                                                                                    <span
                                                                                        key={`${comp}-${cIdx}`}
                                                                                        className="rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-300"
                                                                                    >
                                                                                        &lt;{comp}&gt;
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="rounded-lg bg-blue-500/10 px-2.5 py-1 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                                                                        &lt;{selectedReport.element_context.tag}&gt;
                                                                    </span>
                                                                    {selectedReport.element_context.bounds && (
                                                                        <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                                            {selectedReport.element_context.bounds.width}×
                                                                            {selectedReport.element_context.bounds.height} at (
                                                                            {selectedReport.element_context.bounds.x},{' '}
                                                                            {selectedReport.element_context.bounds.y})
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {selectedReport.element_context.selector && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => copyText('selector', selectedReport.element_context!.selector!)}
                                                                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                                                                    >
                                                                        {copiedKey === 'selector' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                                                        <span>Copy Selector</span>
                                                                    </button>
                                                                )}
                                                            </div>

                                                            {selectedReport.element_context.react_components &&
                                                                selectedReport.element_context.react_components.length > 0 && (
                                                                    <div>
                                                                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                                            React Fiber Component Hierarchy
                                                                        </div>
                                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                                            {selectedReport.element_context.react_components.map((comp, idx) => (
                                                                                <React.Fragment key={`${comp}-${idx}`}>
                                                                                    <span className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-2 py-1 font-mono text-xs font-semibold text-blue-600 dark:text-blue-300">
                                                                                        &lt;{comp}&gt;
                                                                                    </span>
                                                                                    {idx <
                                                                                        selectedReport.element_context!.react_components!.length - 1 && (
                                                                                        <span className="text-slate-400">←</span>
                                                                                    )}
                                                                                </React.Fragment>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                        </>
                                                    )}

                                                    <div>
                                                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                            Target JSON Metadata
                                                        </div>
                                                        <pre className="mt-2 max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                                                            {JSON.stringify(selectedReport.element_context, null, 2)}
                                                        </pre>
                                                    </div>
                                                </>
                                            )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab Panel: Network & Console Telemetry */}
                                    {activeTab === 'network' && (
                                        <div className="space-y-4">
                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Captured HTTP / Fetch / Inertia Requests ({networkCalls.length})
                                                </h3>
                                                {networkCalls.length === 0 ? (
                                                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                                        No API requests were recorded before capture.
                                                    </p>
                                                ) : (
                                                    <div className="mt-3 overflow-x-auto">
                                                        <table className="w-full text-left text-xs">
                                                            <thead>
                                                                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                                                                    <th className="pb-2 pr-3">Status</th>
                                                                    <th className="pb-2 pr-3">Method</th>
                                                                    <th className="pb-2 pr-3">Endpoint</th>
                                                                    <th className="pb-2 pr-3">Duration</th>
                                                                    <th className="pb-2">Request ID</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-200 font-mono text-[11px] dark:divide-slate-800">
                                                                {networkCalls.map((call, idx) => (
                                                                    <tr key={`${call.url}-${idx}`} className="align-top">
                                                                        <td className="py-2 pr-3">
                                                                            <div className="flex flex-wrap items-center gap-1">
                                                                                <span
                                                                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                                                                        !call.ok || (call.status ?? 0) >= 400
                                                                                            ? call.tier === 'background'
                                                                                                ? 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                                                                                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                                                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                                                                    }`}
                                                                                >
                                                                                    {call.status ?? 'ERR'}
                                                                                </span>
                                                                                {(call.count ?? 1) > 1 && (
                                                                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                                                                        ×{call.count}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-2 pr-3 font-bold">{call.method}</td>
                                                                        <td className="py-2 pr-3 max-w-md break-all">
                                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                                <span>{call.url}</span>
                                                                                {call.tier === 'background' && (
                                                                                    <span className="rounded bg-slate-500/15 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-600 dark:text-slate-400">
                                                                                        background
                                                                                    </span>
                                                                                )}
                                                                                {call.triggered_by && (
                                                                                    <span className="rounded bg-blue-500/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-blue-600 dark:text-blue-400">
                                                                                        after: {call.triggered_by}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            {call.error_excerpt && (
                                                                                <div className="mt-1 rounded bg-rose-500/10 p-1.5 text-[10px] text-rose-600 dark:text-rose-400">
                                                                                    {call.error_excerpt}
                                                                                </div>
                                                                            )}
                                                                        </td>
                                                                        <td className="py-2 pr-3 text-slate-500 dark:text-slate-400">{call.duration_ms}ms</td>
                                                                        <td className="py-2 text-slate-500 dark:text-slate-400">{call.request_id || '—'}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    User Action Breadcrumbs ({breadcrumbs.length})
                                                </h3>
                                                {breadcrumbs.length === 0 ? (
                                                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                                        No prior user actions captured before submit.
                                                    </p>
                                                ) : (
                                                    <div className="mt-3 space-y-1.5 font-mono text-[11px]">
                                                        {breadcrumbs.map((crumb, idx) => (
                                                            <div
                                                                key={`${crumb.label}-${idx}`}
                                                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900/70"
                                                            >
                                                                <span className="truncate">
                                                                    <span className="mr-2 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                                                                        {crumb.type}
                                                                    </span>
                                                                    {crumb.label}
                                                                </span>
                                                                <span className="text-[10px] text-slate-500">{crumb.path || ''}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Console Errors & Unhandled Exceptions ({consoleErrors.length})
                                                </h3>
                                                {consoleErrors.length === 0 ? (
                                                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                                        Zero browser console errors recorded.
                                                    </p>
                                                ) : (
                                                    <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-rose-600 dark:border-slate-800 dark:bg-slate-950 dark:text-rose-400">
                                                        {JSON.stringify(consoleErrors, null, 2)}
                                                    </pre>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab Panel: Laravel Logs & SQL Profiler */}
                                    {activeTab === 'logs' && (
                                        <div className="space-y-4">
                                            {backendTrace && (
                                                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-3">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                            Backend SQL & Exception Profiler
                                                        </h3>
                                                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                                                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                                                                {backendTrace.query_count ?? 0} queries · {backendTrace.total_query_ms ?? 0}ms
                                                            </span>
                                                            {(backendTrace.n_plus_one_warnings?.length ?? 0) > 0 && (
                                                                <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 font-bold text-amber-600 dark:text-amber-400">
                                                                    N+1 Detected ({backendTrace.n_plus_one_warnings!.length})
                                                                </span>
                                                            )}
                                                            {(backendTrace.watchdog_alerts?.length ?? 0) > 0 && (
                                                                <span className="rounded-lg bg-rose-500/15 px-2 py-0.5 font-bold text-rose-600 dark:text-rose-400">
                                                                    Watchdog Alerts ({backendTrace.watchdog_alerts!.length})
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {(backendTrace.watchdog_alerts?.length ?? 0) > 0 && (
                                                        <pre className="overflow-x-auto rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 font-mono text-[11px] text-amber-800 dark:text-amber-300">
                                                            {JSON.stringify(backendTrace.watchdog_alerts, null, 2)}
                                                        </pre>
                                                    )}
                                                    {(backendTrace.exceptions?.length ?? 0) > 0 && (
                                                        <pre className="overflow-x-auto rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                                                            {JSON.stringify(backendTrace.exceptions, null, 2)}
                                                        </pre>
                                                    )}
                                                    {(backendTrace.notable_queries?.length ?? 0) > 0 && (
                                                        <pre className="max-h-56 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950">
                                                            {JSON.stringify(backendTrace.notable_queries, null, 2)}
                                                        </pre>
                                                    )}
                                                </div>
                                            )}

                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <div className="mb-3 flex items-center justify-between">
                                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        Correlated Backend Log Excerpt
                                                    </h3>
                                                    {selectedReport.server_log_excerpt && (
                                                        <button
                                                            type="button"
                                                            onClick={() => copyText('logs', selectedReport.server_log_excerpt!)}
                                                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                                                        >
                                                            {copiedKey === 'logs' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                                            <span>Copy Logs</span>
                                                        </button>
                                                    )}
                                                </div>
                                                <pre className="max-h-[500px] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                                                    {selectedReport.server_log_excerpt || 'No correlated Laravel log lines recorded for this request.'}
                                                </pre>
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab Panel: Page State & Event Timeline */}
                                    {activeTab === 'props' && (
                                        <div className="space-y-4">
                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Accountability Event Timeline & Comments
                                                </h3>
                                                <form onSubmit={(e) => void handlePostComment(e)} className="mt-3 flex flex-wrap gap-2">
                                                    <input
                                                        type="text"
                                                        value={commentText}
                                                        onChange={(e) => setCommentText(e.target.value)}
                                                        placeholder="Add developer note, root-cause update, or question..."
                                                        className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                    />
                                                    <button
                                                        type="submit"
                                                        disabled={savingComment || commentText.trim().length < 2}
                                                        className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 dark:bg-blue-600 cursor-pointer"
                                                    >
                                                        {savingComment ? 'Posting...' : 'Add Comment'}
                                                    </button>
                                                </form>
                                                <div className="mt-3 space-y-2.5">
                                                    {(selectedReport.events ?? []).map((ev) => (
                                                        <div
                                                            key={ev.id}
                                                            className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70"
                                                        >
                                                            <div>
                                                                <span className="font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                                                                    {formatStatusLabel(ev.event_type)}
                                                                </span>
                                                                <span className="ml-2 text-slate-500 dark:text-slate-400">
                                                                    by{' '}
                                                                    <strong className="text-slate-900 dark:text-slate-200">
                                                                        {ev.actor_name || 'System'}
                                                                    </strong>{' '}
                                                                    {ev.actor_type ? `(${ev.actor_type})` : ''}
                                                                </span>
                                                                {ev.note && (
                                                                    <div className="mt-1 text-slate-600 dark:text-slate-300">{ev.note}</div>
                                                                )}
                                                            </div>
                                                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                                                {formatDateTime(ev.created_at)}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141926]">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Redacted Inertia Page & Auth State
                                                </h3>
                                                <pre className="mt-3 max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                                                    {JSON.stringify(selectedReport.page_state || {}, null, 2)}
                                                </pre>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </section>
                        </>
                    )}
                </main>
            </div>

            {/* Fullscreen Screenshot Zoom Lightbox */}
            {lightboxUrl && (
                <div
                    onClick={() => setLightboxUrl(null)}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs cursor-zoom-out"
                >
                    <button
                        type="button"
                        onClick={() => setLightboxUrl(null)}
                        className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
                    >
                        <X className="h-5 w-5" />
                    </button>
                    <img
                        src={lightboxUrl}
                        alt="Full resolution QA screenshot"
                        onClick={(e) => e.stopPropagation()}
                        className="max-h-[92vh] max-w-[94vw] rounded-xl object-contain shadow-2xl cursor-default"
                    />
                </div>
            )}

            {/* CLI / MCP Quick Reference Modal */}
            {showMcpHelp && (
                <div
                    onClick={() => setShowMcpHelp(false)}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#141926] dark:text-slate-100 space-y-4"
                    >
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Terminal className="h-4 w-4 text-blue-500" />
                                <h3 className="text-sm font-bold">Developer CLI & AI MCP Access</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowMcpHelp(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="space-y-3 text-xs">
                            <div>
                                <div className="font-semibold">Artisan CLI Commands</div>
                                <pre className="mt-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950">
{`php artisan qa:list --status=open --sort=severity
php artisan qa:show ${selectedReport?.reference || 'QA-0001'} --ide
php artisan qa:prompt ${selectedReport?.reference || 'QA-0001'} | pbcopy
php artisan qa:resolve ${selectedReport?.reference || 'QA-0001'} --git --note="Fixed validation"
php artisan qa:doctor && php artisan qa:install`}
                                </pre>
                            </div>
                            <div>
                                <div className="font-semibold">Laravel MCP Server (7 Tools · 2 Prompts · 1 Resource)</div>
                                <pre className="mt-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950">
{`php artisan mcp:start qa-reporter
# Remote MCP URL: ${prefix}/mcp (Bearer QA_REPORTER_API_TOKEN)
# Tools: qa_stats, list_qa_issues, search_qa_by_file, get_qa_issue,
#        claim_qa_issue, comment_qa_issue, resolve_qa_issue`}
                                </pre>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
