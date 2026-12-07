import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
    Bug,
    Camera,
    Check,
    Copy,
    Crosshair,
    ExternalLink,
    Pencil,
    RotateCcw,
    Send,
    Shield,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import {
    collectDeviceContext,
    collectRedactedPageState,
    getCapturedConsoleErrors,
    getCapturedNetworkCalls,
    getLastRequestId,
    type QaReporterConfig,
} from './telemetry';
import {
    formatReactGrabSnippet,
    inspectDomElement,
    type PickedElementContext,
} from './element-inspector';
import { captureViewportPng, readImageFileAsDataUrl } from './screenshot';

interface HostProps {
    config: QaReporterConfig;
    currentComponent?: string;
    currentRouteName?: string | null;
    pageProps?: Record<string, unknown>;
}

const GUEST_STORAGE_KEY = 'qa_reporter_guest_identity';

function getStoredGuestIdentity(): { name: string; email: string } {
    try {
        const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
        if (!raw) {
            return { name: '', email: '' };
        }
        const parsed = JSON.parse(raw) as { name?: string; email?: string };
        return {
            name: typeof parsed.name === 'string' ? parsed.name : '',
            email: typeof parsed.email === 'string' ? parsed.email : '',
        };
    } catch {
        return { name: '', email: '' };
    }
}

function csrfTokenFromDom(): string {
    return (
        document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ||
        ''
    );
}

function buildQuickAgentPrompt(params: {
    reference: string;
    title: string;
    description: string;
    severity: string;
    category: string;
    url: string;
    component?: string;
    element: PickedElementContext | null;
}): string {
    const lines = [
        `# ${params.reference}: ${params.title}`,
        `- Severity: ${params.severity} | Category: ${params.category}`,
        `- URL: ${params.url}`,
    ];
    if (params.component) {
        lines.push(`- Inertia Component: ${params.component}`);
    }
    if (params.description.trim()) {
        lines.push('', '## Description', params.description.trim());
    }
    if (params.element) {
        lines.push('', '## Selected Element', '```text', formatReactGrabSnippet(params.element), '```');
    }
    const failedCalls = getCapturedNetworkCalls().filter((c) => !c.ok || (c.status ?? 0) >= 400);
    if (failedCalls.length > 0) {
        lines.push('', '## Failed Network Calls', '```json', JSON.stringify(failedCalls, null, 2), '```');
    }
    const consoleErrors = getCapturedConsoleErrors();
    if (consoleErrors.length > 0) {
        lines.push('', '## Console Errors', '```json', JSON.stringify(consoleErrors.slice(-10), null, 2), '```');
    }
    lines.push('', `> Run \`php artisan qa:show ${params.reference}\` or inspect via QA Reporter MCP for server logs & screenshot.`);
    return lines.join('\n');
}

export default function QaReporterHost({
    config,
    currentComponent,
    currentRouteName,
    pageProps,
}: HostProps) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [isOpen, setIsOpen] = useState(false);
    const [isPicking, setIsPicking] = useState(false);
    const [hoverBox, setHoverBox] = useState<{
        x: number;
        y: number;
        width: number;
        height: number;
        label: string;
    } | null>(null);

    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('medium');
    const [category, setCategory] = useState<'bug' | 'ui' | 'api' | 'performance' | 'copy' | 'security' | 'other'>('bug');
    const [guestName, setGuestName] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().name : ''));
    const [guestEmail, setGuestEmail] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().email : ''));
    const [pickedElement, setPickedElement] = useState<PickedElementContext | null>(null);
    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    const [rawScreenshotUrl, setRawScreenshotUrl] = useState<string | null>(null);
    const [annotating, setAnnotating] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [capturingShot, setCapturingShot] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [toastBanner, setToastBanner] = useState<string | null>(null);
    const [submittedReceipt, setSubmittedReceipt] = useState<{
        id: number;
        reference: string;
        prompt: string;
    } | null>(null);
    const [copiedPrompt, setCopiedPrompt] = useState(false);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);

    const showNotice = useCallback((msg: string) => {
        setToastBanner(msg);
        window.setTimeout(() => {
            setToastBanner((prev) => (prev === msg ? null : prev));
        }, 3500);
    }, []);

    const openReportModal = useCallback(async (elementOverride?: PickedElementContext | null) => {
        setMenuOpen(false);
        setSubmittedReceipt(null);
        setErrorMsg(null);
        setAnnotating(false);
        if (elementOverride !== undefined) {
            setPickedElement(elementOverride);
        }

        setCapturingShot(true);
        const shot = await captureViewportPng();
        setCapturingShot(false);
        if (shot) {
            setScreenshotUrl(shot);
            setRawScreenshotUrl(shot);
        }

        setIsOpen(true);
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'q') {
                event.preventDefault();
                void openReportModal();
            }
            if (event.key === 'Escape' && isPicking) {
                event.preventDefault();
                setIsPicking(false);
                setHoverBox(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isPicking, openReportModal]);

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        const onPaste = async (event: ClipboardEvent) => {
            const items = event.clipboardData?.items;
            if (!items) {
                return;
            }
            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        const dataUrl = await readImageFileAsDataUrl(file);
                        if (dataUrl) {
                            setScreenshotUrl(dataUrl);
                            setRawScreenshotUrl(dataUrl);
                            setAnnotating(false);
                            showNotice('Pasted screenshot from clipboard.');
                        }
                    }
                    break;
                }
            }
        };
        window.addEventListener('paste', onPaste);
        return () => window.removeEventListener('paste', onPaste);
    }, [isOpen, showNotice]);

    useEffect(() => {
        if (!isPicking) {
            return;
        }

        const handleMouseMove = (event: MouseEvent) => {
            const el = document.elementFromPoint(event.clientX, event.clientY);
            if (!el || el.closest('[data-qa-reporter-ignore="true"]')) {
                setHoverBox(null);
                return;
            }
            const rect = el.getBoundingClientRect();
            const info = inspectDomElement(el);
            const compLabel = info.react_components[0] ? `<${info.react_components[0]}>` : `<${info.tag}>`;
            setHoverBox({
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height,
                label: `${compLabel} · ${info.selector}`,
            });
        };

        const handleClick = (event: MouseEvent) => {
            const target = document.elementFromPoint(event.clientX, event.clientY);
            if (!target || target.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();

            const info = inspectDomElement(target);
            setIsPicking(false);
            setHoverBox(null);

            if (event.shiftKey) {
                const snippet = formatReactGrabSnippet(info);
                void navigator.clipboard?.writeText(snippet);
                showNotice('Copied React/DOM context to clipboard.');
                return;
            }

            void openReportModal(info);
        };

        document.addEventListener('mousemove', handleMouseMove, true);
        document.addEventListener('click', handleClick, true);
        return () => {
            document.removeEventListener('mousemove', handleMouseMove, true);
            document.removeEventListener('click', handleClick, true);
        };
    }, [isPicking, openReportModal, showNotice]);

    useEffect(() => {
        if (!annotating || !screenshotUrl || !canvasRef.current) {
            return;
        }
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return;
        }
        const img = new Image();
        img.onload = () => {
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        };
        img.src = screenshotUrl;
    }, [annotating, screenshotUrl]);

    const canvasCoords = (event: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * canvas.width,
            y: ((event.clientY - rect.top) / rect.height) * canvas.height,
        };
    };

    const startDraw = (event: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
            return;
        }
        isDrawingRef.current = true;
        const { x, y } = canvasCoords(event);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 320));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const moveDraw = (event: React.MouseEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current || !canvasRef.current) {
            return;
        }
        const ctx = canvasRef.current.getContext('2d');
        if (!ctx) {
            return;
        }
        const { x, y } = canvasCoords(event);
        ctx.lineTo(x, y);
        ctx.stroke();
    };

    const endDraw = () => {
        if (!isDrawingRef.current || !canvasRef.current) {
            return;
        }
        isDrawingRef.current = false;
        try {
            setScreenshotUrl(canvasRef.current.toDataURL('image/png'));
        } catch {
            // Keep existing screenshot if canvas export fails.
        }
    };

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        const dataUrl = await readImageFileAsDataUrl(file);
        if (dataUrl) {
            setScreenshotUrl(dataUrl);
            setRawScreenshotUrl(dataUrl);
            setAnnotating(false);
        }
        event.target.value = '';
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setErrorMsg(null);

        if (title.trim().length < 3) {
            setErrorMsg('Please enter at least 3 characters for the summary.');
            return;
        }

        if (!config.reporter && (guestName.trim() || guestEmail.trim())) {
            try {
                window.localStorage.setItem(
                    GUEST_STORAGE_KEY,
                    JSON.stringify({ name: guestName.trim(), email: guestEmail.trim() }),
                );
            } catch {
                // Ignore private mode storage failures.
            }
        }

        setSubmitting(true);
        try {
            const payload = {
                title: title.trim(),
                description: description.trim() || null,
                severity,
                category,
                page_url: window.location.href,
                route_name: currentRouteName || null,
                inertia_component: currentComponent || null,
                request_id: getLastRequestId(),
                reporter_name: config.reporter ? undefined : guestName.trim() || null,
                reporter_email: config.reporter ? undefined : guestEmail.trim() || null,
                device_context: collectDeviceContext(),
                element_context: pickedElement,
                page_state: collectRedactedPageState(currentComponent, pageProps),
                console_errors: getCapturedConsoleErrors(),
                network_calls: getCapturedNetworkCalls(),
                screenshot_data_url: screenshotUrl,
            };

            const res = await axios.post(config.submitUrl || '/_qa/reports', payload, {
                headers: {
                    'X-CSRF-TOKEN': csrfTokenFromDom(),
                },
            });

            const reference = String(res.data?.reference || 'QA-NEW');
            const id = Number(res.data?.id || 0);
            const prompt = buildQuickAgentPrompt({
                reference,
                title: title.trim(),
                description: description.trim(),
                severity,
                category,
                url: window.location.href,
                component: currentComponent,
                element: pickedElement,
            });

            setSubmittedReceipt({ id, reference, prompt });
            setTitle('');
            setDescription('');
            setPickedElement(null);
            setAnnotating(false);
        } catch (err: unknown) {
            const axiosErr = axios.isAxiosError(err) ? err : null;
            const msg =
                (axiosErr?.response?.data as { message?: string } | undefined)?.message ||
                'Could not submit QA report. Please try again.';
            setErrorMsg(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const recentNetwork = getCapturedNetworkCalls();
    const recentErrors = getCapturedConsoleErrors();
    const failedCount = recentNetwork.filter((c) => !c.ok || (c.status ?? 0) >= 400).length;

    return (
        <div data-qa-reporter-ignore="true" className="font-sans">
            {toastBanner && (
                <div className="fixed bottom-20 right-4 z-[99998] rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white shadow-xl">
                    {toastBanner}
                </div>
            )}

            {/* Interactive react-grab / element picker overlay */}
            {isPicking && (
                <>
                    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[99999] flex items-center gap-3 rounded-full border border-blue-500/40 bg-zinc-950/95 px-4 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur">
                        <Crosshair className="h-4 w-4 text-blue-400 animate-pulse" />
                        <span>Click any element to report · Shift+Click copies React/DOM context · Esc cancels</span>
                        <button
                            type="button"
                            onClick={() => {
                                setIsPicking(false);
                                setHoverBox(null);
                            }}
                            className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] hover:bg-zinc-700 cursor-pointer"
                        >
                            Cancel
                        </button>
                    </div>
                    {hoverBox && (
                        <div
                            style={{
                                left: hoverBox.x,
                                top: hoverBox.y,
                                width: Math.max(4, hoverBox.width),
                                height: Math.max(4, hoverBox.height),
                            }}
                            className="pointer-events-none fixed z-[99998] rounded border-2 border-blue-500 bg-blue-500/15 transition-all duration-75"
                        >
                            <div className="absolute -top-6 left-0 max-w-[420px] truncate rounded bg-blue-600 px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow">
                                {hoverBox.label}
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Floating Launcher Pill */}
            <div className="fixed bottom-4 right-4 z-[99990] flex flex-col items-end gap-2">
                {menuOpen && (
                    <div className="w-56 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1.5 shadow-2xl text-xs">
                        <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                            <span>QA · {config.environment || 'staging'}</span>
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400">
                                DEV/QA
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => void openReportModal()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                        >
                            <Camera className="h-3.5 w-3.5 text-rose-500" />
                            <span>Report Problem</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setMenuOpen(false);
                                setIsPicking(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                        >
                            <Crosshair className="h-3.5 w-3.5 text-blue-500" />
                            <span>Pick Element / Component</span>
                        </button>
                        <a
                            href={config.triageUrl || '/_qa'}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setMenuOpen(false)}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                        >
                            <span className="flex items-center gap-2">
                                <Shield className="h-3.5 w-3.5 text-emerald-500" />
                                <span>Open Triage Board</span>
                            </span>
                            <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                    </div>
                )}

                <div className="flex items-center overflow-hidden rounded-full border border-zinc-800/80 dark:border-zinc-700 bg-zinc-950 text-white shadow-xl">
                    <button
                        type="button"
                        onClick={() => void openReportModal()}
                        title="Report a Problem (Alt+Shift+Q)"
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                        <Bug className="h-3.5 w-3.5 text-rose-400" />
                        <span className="hidden sm:inline">Report Issue</span>
                        {(failedCount > 0 || recentErrors.length > 0) && (
                            <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                                {failedCount + recentErrors.length}
                            </span>
                        )}
                    </button>
                    <div className="h-4 w-px bg-zinc-800" />
                    <button
                        type="button"
                        onClick={() => {
                            setMenuOpen(false);
                            setIsPicking((prev) => !prev);
                        }}
                        title="Pick Element / React Component"
                        className="px-2.5 py-2 hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                        <Crosshair className={`h-3.5 w-3.5 ${isPicking ? 'text-blue-400' : 'text-zinc-300'}`} />
                    </button>
                    <div className="h-4 w-px bg-zinc-800" />
                    <button
                        type="button"
                        onClick={() => setMenuOpen((prev) => !prev)}
                        title="QA Menu"
                        className="px-2.5 py-2 text-[11px] font-bold text-zinc-400 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer"
                    >
                        ···
                    </button>
                </div>
            </div>

            {/* Report Modal */}
            {isOpen && (
                <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
                    <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500">
                                    <Bug className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold leading-tight">Report a Problem ({config.environment || 'staging'})</h2>
                                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                        {config.reporter
                                            ? `Submitting as ${config.reporter.name || config.reporter.email} (${config.reporter.role || config.reporter.guard})`
                                            : 'Full telemetry, API logs & device metadata are attached automatically'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {submittedReceipt ? (
                            <div className="space-y-4 overflow-y-auto p-5">
                                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                                            Saved as {submittedReceipt.reference}
                                        </span>
                                        <a
                                            href={`${config.triageUrl || '/_qa'}?issue=${submittedReceipt.id}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 underline"
                                        >
                                            <span>Open in Triage Board</span>
                                            <ExternalLink className="h-3 w-3" />
                                        </a>
                                    </div>
                                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                                        Copy the Markdown packet below to hand straight to a developer or AI coding agent, or view it anytime in the QA board / MCP.
                                    </p>
                                </div>

                                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-3">
                                    <div className="mb-2 flex items-center justify-between">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                                            Agent-Ready Markdown Packet
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void navigator.clipboard?.writeText(submittedReceipt.prompt);
                                                setCopiedPrompt(true);
                                                window.setTimeout(() => setCopiedPrompt(false), 2000);
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 dark:bg-white px-2.5 py-1 text-[11px] font-semibold text-white dark:text-zinc-900 cursor-pointer"
                                        >
                                            {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                            <span>{copiedPrompt ? 'Copied!' : 'Copy Prompt'}</span>
                                        </button>
                                    </div>
                                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                                        {submittedReceipt.prompt}
                                    </pre>
                                </div>

                                <div className="flex justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setSubmittedReceipt(null)}
                                        className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-semibold cursor-pointer"
                                    >
                                        Report Another
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-lg bg-zinc-900 dark:bg-white px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 cursor-pointer"
                                    >
                                        Done
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
                                {errorMsg && (
                                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-600 dark:text-rose-400 font-medium">
                                        {errorMsg}
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <label className="font-semibold text-zinc-700 dark:text-zinc-300">Issue Summary *</label>
                                    <input
                                        type="text"
                                        required
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder="e.g. Export CSV button returns 500 on filtered dates"
                                        className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs outline-none focus:border-blue-500"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <label className="font-semibold text-zinc-700 dark:text-zinc-300">Severity</label>
                                        <select
                                            value={severity}
                                            onChange={(e) => setSeverity(e.target.value as typeof severity)}
                                            className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs"
                                        >
                                            <option value="critical">Critical (Blocker / 500)</option>
                                            <option value="high">High (Broken flow)</option>
                                            <option value="medium">Medium (UX / Minor bug)</option>
                                            <option value="low">Low (Copy / Cosmetic)</option>
                                        </select>
                                    </div>
                                    <div className="space-y-1.5">
                                        <label className="font-semibold text-zinc-700 dark:text-zinc-300">Category</label>
                                        <select
                                            value={category}
                                            onChange={(e) => setCategory(e.target.value as typeof category)}
                                            className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs"
                                        >
                                            <option value="bug">Functional Bug</option>
                                            <option value="ui">UI / Layout / Dark Mode</option>
                                            <option value="api">API / Backend Error</option>
                                            <option value="performance">Slow / Performance</option>
                                            <option value="copy">Copy / Label</option>
                                            <option value="security">Access / Permission</option>
                                            <option value="other">Other</option>
                                        </select>
                                    </div>
                                </div>

                                {!config.reporter && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1.5">
                                            <label className="font-semibold text-zinc-700 dark:text-zinc-300">Your Name (optional)</label>
                                            <input
                                                type="text"
                                                value={guestName}
                                                onChange={(e) => setGuestName(e.target.value)}
                                                placeholder="Client / QA Name"
                                                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="font-semibold text-zinc-700 dark:text-zinc-300">Your Email (optional)</label>
                                            <input
                                                type="email"
                                                value={guestEmail}
                                                onChange={(e) => setGuestEmail(e.target.value)}
                                                placeholder="tester@company.com"
                                                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs"
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <label className="font-semibold text-zinc-700 dark:text-zinc-300">Steps / Expected vs Actual</label>
                                    <textarea
                                        rows={3}
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        placeholder="What did you click, what happened, and what should happen instead?"
                                        className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs outline-none focus:border-blue-500"
                                    />
                                </div>

                                {/* Target Element Picker Badge */}
                                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                            Target Element / React Component
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsOpen(false);
                                                    setIsPicking(true);
                                                }}
                                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                                            >
                                                <Crosshair className="h-3 w-3 text-blue-500" />
                                                <span>{pickedElement ? 'Re-pick' : 'Pick Element'}</span>
                                            </button>
                                            {pickedElement && (
                                                <button
                                                    type="button"
                                                    onClick={() => setPickedElement(null)}
                                                    className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {pickedElement ? (
                                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                                            {formatReactGrabSnippet(pickedElement)}
                                        </pre>
                                    ) : (
                                        <p className="mt-1 text-[11px] text-zinc-500">
                                            Optional: click Pick Element to highlight a specific button, card, or section.
                                        </p>
                                    )}
                                </div>

                                {/* Screenshot + Annotate */}
                                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                            Screenshot {capturingShot ? '(Capturing...)' : '(or Ctrl+V paste)'}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            {screenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAnnotating((prev) => !prev)}
                                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold cursor-pointer ${
                                                        annotating
                                                            ? 'border-rose-500 bg-rose-500 text-white'
                                                            : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950'
                                                    }`}
                                                >
                                                    <Pencil className="h-3 w-3" />
                                                    <span>{annotating ? 'Done Drawing' : 'Draw / Highlight'}</span>
                                                </button>
                                            )}
                                            {rawScreenshotUrl && screenshotUrl !== rawScreenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setScreenshotUrl(rawScreenshotUrl);
                                                        setAnnotating(false);
                                                    }}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 font-semibold cursor-pointer"
                                                >
                                                    <RotateCcw className="h-3 w-3" />
                                                    <span>Reset</span>
                                                </button>
                                            )}
                                            <label className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 font-semibold cursor-pointer">
                                                <Upload className="h-3 w-3" />
                                                <span>Upload</span>
                                                <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
                                            </label>
                                            {screenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setScreenshotUrl(null);
                                                        setAnnotating(false);
                                                    }}
                                                    className="text-zinc-400 hover:text-rose-500 cursor-pointer p-1"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {screenshotUrl && (
                                        annotating ? (
                                            <canvas
                                                ref={canvasRef}
                                                onMouseDown={startDraw}
                                                onMouseMove={moveDraw}
                                                onMouseUp={endDraw}
                                                onMouseLeave={endDraw}
                                                className="max-h-56 w-full cursor-crosshair rounded-lg border border-zinc-300 dark:border-zinc-700 object-contain bg-black/5"
                                            />
                                        ) : (
                                            <img
                                                src={screenshotUrl}
                                                alt="Captured QA viewport"
                                                className="max-h-48 w-full rounded-lg border border-zinc-200 dark:border-zinc-800 object-contain bg-black/5"
                                            />
                                        )
                                    )}
                                </div>

                                {/* Auto-Captured Diagnostics Summary */}
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-900 px-2 py-1">
                                        Page: <strong className="text-zinc-800 dark:text-zinc-200">{currentComponent || 'Page'}</strong>
                                    </span>
                                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-900 px-2 py-1">
                                        API calls: <strong className="text-zinc-800 dark:text-zinc-200">{recentNetwork.length}</strong>
                                        {failedCount > 0 && <span className="text-rose-500"> ({failedCount} failed)</span>}
                                    </span>
                                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-900 px-2 py-1">
                                        Console errors: <strong className={recentErrors.length > 0 ? 'text-rose-500' : 'text-zinc-800 dark:text-zinc-200'}>{recentErrors.length}</strong>
                                    </span>
                                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-900 px-2 py-1">
                                        Laravel logs auto-attached
                                    </span>
                                </div>

                                <div className="flex items-center justify-end gap-2 border-t border-zinc-200 dark:border-zinc-800 pt-3">
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-4 py-2 font-semibold cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-4 py-2 font-semibold text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                        <span>{submitting ? 'Sending...' : 'Submit Issue'}</span>
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
