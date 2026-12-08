import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
    AlertTriangle,
    Bug,
    Camera,
    ClipboardList,
    Crosshair,
    ExternalLink,
    Shield,
    X,
} from 'lucide-react';
import shadowCss from './shadow.css?inline';
import {
    collectDeviceContext,
    collectRedactedPageState,
    getCapturedBreadcrumbs,
    getCapturedConsoleErrors,
    getCapturedNetworkCalls,
    getFailedNetworkCalls,
    getLastRequestId,
    subscribeCrashSignals,
    type CrashSignal,
    type QaReporterConfig,
} from './telemetry';
import { captureViewportPng, readImageFileAsDataUrl } from './screenshot';
import {
    GUEST_STORAGE_KEY,
    QA_DRAFT_STORAGE_KEY,
    buildQuickAgentPrompt,
    csrfTokenFromDom,
    getStoredGuestIdentity,
    hasDraftCommentsOrText,
    type MyReportSummary,
    type PickedTargetItem,
    type QaErrorChip,
    type StoredQaDraft,
    type SubmittedReceiptState,
} from './qa-helpers';

const LazyPickerLayer = lazy(() => import('./components/QaPickerLayer'));
const LazyComposerPanel = lazy(() => import('./components/QaComposerPanel'));
const LazyAnnotateStudio = lazy(() => import('./components/QaAnnotateStudio'));
const LazyMyReportsModal = lazy(() => import('./components/QaMyReportsModal'));

interface HostProps {
    config: QaReporterConfig;
    currentComponent?: string;
    currentRouteName?: string | null;
    pageProps?: Record<string, unknown>;
}

export default function QaReporterHost({
    config,
    currentComponent,
    currentRouteName,
    pageProps,
}: HostProps) {
    const shadowHostRef = useRef<HTMLDivElement | null>(null);
    const [shadowMountNode, setShadowMountNode] = useState<HTMLElement | null>(null);

    const [menuOpen, setMenuOpen] = useState(false);
    const [isOpen, setIsOpen] = useState(false);
    const [isPicking, setIsPicking] = useState(false);

    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('medium');
    const [guestName, setGuestName] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().name : ''));
    const [guestEmail, setGuestEmail] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().email : ''));
    const [pickedTargets, setPickedTargets] = useState<PickedTargetItem[]>([]);
    const [hasSavedDraft, setHasSavedDraft] = useState(false);
    const [selectedErrorItems, setSelectedErrorItems] = useState<string[]>([]);
    const [showBackgroundErrors, setShowBackgroundErrors] = useState(false);
    const [telemetryOverride, setTelemetryOverride] = useState<boolean | null>(null);

    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    const [rawScreenshotUrl, setRawScreenshotUrl] = useState<string | null>(null);
    const [studioOpen, setStudioOpen] = useState(false);
    const [studioInitialUrl, setStudioInitialUrl] = useState<string | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const [capturingShot, setCapturingShot] = useState(false);
    const [shotTimeoutNote, setShotTimeoutNote] = useState<string | null>(null);
    const [crashBanner, setCrashBanner] = useState<CrashSignal | null>(null);
    const [myReportsOpen, setMyReportsOpen] = useState(false);
    const [loadingMyReports, setLoadingMyReports] = useState(false);
    const [myReports, setMyReports] = useState<MyReportSummary[]>([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [toastBanner, setToastBanner] = useState<string | null>(null);
    const [submittedReceipt, setSubmittedReceipt] = useState<SubmittedReceiptState | null>(null);
    const [copiedPrompt, setCopiedPrompt] = useState(false);

    const pickedDomElementsRef = useRef<Map<string, Element>>(new Map());
    const draftHydratedRef = useRef(false);
    const captureGenRef = useRef(0);

    const canViewAgentTools = Boolean(config.canAccessTriage);

    // Mount isolated Shadow DOM portal with compiled Tailwind utility CSS
    useEffect(() => {
        const host = shadowHostRef.current;
        if (!host) {
            return;
        }
        const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
        shadow.innerHTML = '';

        const styleEl = document.createElement('style');
        styleEl.textContent = shadowCss;
        shadow.appendChild(styleEl);

        const mountDiv = document.createElement('div');
        mountDiv.id = 'qa-shadow-mount';
        mountDiv.setAttribute('data-qa-reporter-ignore', 'true');
        if (document.documentElement.classList.contains('dark')) {
            mountDiv.classList.add('dark');
        }
        shadow.appendChild(mountDiv);
        setShadowMountNode(mountDiv);

        const themeObserver = new MutationObserver(() => {
            if (document.documentElement.classList.contains('dark')) {
                mountDiv.classList.add('dark');
            } else {
                mountDiv.classList.remove('dark');
            }
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        return () => {
            themeObserver.disconnect();
            setShadowMountNode(null);
        };
    }, []);

    const showNotice = useCallback((msg: string) => {
        setToastBanner(msg);
        window.setTimeout(() => {
            setToastBanner((prev) => (prev === msg ? null : prev));
        }, 3200);
    }, []);

    useEffect(() => {
        return subscribeCrashSignals((signal) => {
            setCrashBanner(signal);
        });
    }, []);

    const triggerBackgroundScreenshot = useCallback(() => {
        const gen = ++captureGenRef.current;
        setCapturingShot(true);
        setShotTimeoutNote(null);

        window.requestAnimationFrame(() => {
            void captureViewportPng().then((shot) => {
                if (captureGenRef.current !== gen) {
                    return;
                }
                setCapturingShot(false);
                if (shot) {
                    setScreenshotUrl(shot);
                    setRawScreenshotUrl(shot);
                    setStudioInitialUrl(shot);
                } else {
                    setShotTimeoutNote('Preview skipped or timed out — paste (Ctrl+V) or Upload.');
                }
            });
        });
    }, []);

    const openReportModal = useCallback(
        (targetsOverride?: PickedTargetItem[]) => {
            setMenuOpen(false);
            setIsPicking(false);
            setSubmittedReceipt(null);
            setErrorMsg(null);
            setStudioOpen(false);

            const activeTargets = targetsOverride !== undefined ? targetsOverride : pickedTargets;
            if (targetsOverride !== undefined) {
                setPickedTargets(targetsOverride);
            }

            if (activeTargets.length > 0 && !title.trim()) {
                const noted = activeTargets.find((t) => t.note && t.note.trim());
                if (noted?.note) {
                    setTitle(noted.note.replace(/\s+/g, ' ').trim().slice(0, 120));
                }
            }

            setIsOpen(true);

            if (activeTargets.length === 0 && !screenshotUrl) {
                triggerBackgroundScreenshot();
            } else {
                setCapturingShot(false);
                setShotTimeoutNote(null);
            }
        },
        [pickedTargets, screenshotUrl, title, triggerBackgroundScreenshot],
    );

    const clearAllDraftData = useCallback(() => {
        setTitle('');
        setDescription('');
        setSeverity('medium');
        setPickedTargets([]);
        pickedDomElementsRef.current.clear();
        setSelectedErrorItems([]);
        setTelemetryOverride(null);
        setScreenshotUrl(null);
        setRawScreenshotUrl(null);
        setStudioInitialUrl(null);
        setStudioOpen(false);
        setHasSavedDraft(false);
        setErrorMsg(null);
        try {
            window.localStorage.removeItem(QA_DRAFT_STORAGE_KEY);
        } catch {
            // Ignore storage failure.
        }
    }, []);

    // Global shortcut & Escape handler when composer or menu is open
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'q') {
                event.preventDefault();
                openReportModal();
                return;
            }
            if (!isPicking && event.key === 'Escape' && (isOpen || menuOpen) && !studioOpen) {
                event.preventDefault();
                setMenuOpen(false);
                setIsOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, isPicking, menuOpen, openReportModal, studioOpen]);

    // Clipboard screenshot paste when composer is open
    useEffect(() => {
        if (!isOpen) {
            return;
        }
        const onPaste = (event: ClipboardEvent) => {
            const items = event.clipboardData?.items;
            if (!items) {
                return;
            }
            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        void readImageFileAsDataUrl(file).then((dataUrl) => {
                            if (dataUrl) {
                                captureGenRef.current++;
                                setCapturingShot(false);
                                setShotTimeoutNote(null);
                                setScreenshotUrl(dataUrl);
                                setRawScreenshotUrl(dataUrl);
                                setStudioInitialUrl(dataUrl);
                            }
                        });
                    }
                }
            }
        };
        window.addEventListener('paste', onPaste);
        return () => window.removeEventListener('paste', onPaste);
    }, [isOpen]);

    // Hydrate saved draft comments/pins cleanly
    useEffect(() => {
        if (draftHydratedRef.current) {
            return;
        }
        draftHydratedRef.current = true;
        if (typeof window === 'undefined') {
            return;
        }
        try {
            const raw = window.localStorage.getItem(QA_DRAFT_STORAGE_KEY);
            if (!raw) {
                return;
            }
            const parsed = JSON.parse(raw) as Partial<StoredQaDraft>;
            const rawTargets = Array.isArray(parsed.targets) ? parsed.targets : [];
            const tTitle = typeof parsed.title === 'string' ? parsed.title : '';
            const tDesc = typeof parsed.description === 'string' ? parsed.description : '';
            if (!hasDraftCommentsOrText(rawTargets, tTitle, tDesc)) {
                window.localStorage.removeItem(QA_DRAFT_STORAGE_KEY);
                return;
            }

            const hydratedTargets: PickedTargetItem[] = rawTargets.map((t, i) => ({
                ...t,
                uid: `qa-draft-${Date.now()}-${i}`,
                is_draft: true,
                page_path: t.page_path || (typeof parsed.pathname === 'string' ? parsed.pathname : undefined),
            }));

            setPickedTargets(hydratedTargets);
            setTitle(tTitle);
            setDescription(tDesc);
            if (parsed.severity && ['critical', 'high', 'medium', 'low'].includes(parsed.severity)) {
                setSeverity(parsed.severity);
            }
            if (Array.isArray(parsed.selectedErrorItems)) {
                setSelectedErrorItems(parsed.selectedErrorItems);
            }
            setHasSavedDraft(true);

            if (parsed.pathname === window.location.pathname) {
                window.setTimeout(() => {
                    hydratedTargets.forEach((t) => {
                        if (!t.uid || !t.selector) {
                            return;
                        }
                        try {
                            const matchedEl = document.querySelector(t.selector);
                            if (matchedEl) {
                                pickedDomElementsRef.current.set(t.uid, matchedEl);
                            }
                        } catch {
                            // Ignore invalid restored selector.
                        }
                    });
                }, 140);

                if (parsed.wasPicking) {
                    setIsPicking(true);
                    showNotice(`Draft restored (${hydratedTargets.length} commented pin${hydratedTargets.length === 1 ? '' : 's'}).`);
                }
            }
        } catch {
            // Ignore corrupt draft storage.
        }
    }, [showNotice]);

    // Persist draft only when comments/title/description exist
    useEffect(() => {
        if (!draftHydratedRef.current || typeof window === 'undefined') {
            return;
        }
        const shouldSave = hasDraftCommentsOrText(pickedTargets, title, description);
        if (!shouldSave) {
            setHasSavedDraft(false);
            try {
                window.localStorage.removeItem(QA_DRAFT_STORAGE_KEY);
            } catch {
                // Ignore storage failure.
            }
            return;
        }

        const commentedOnly = pickedTargets
            .filter((t) => Boolean(t.note && t.note.trim()))
            .map(({ uid: _uid, screenshot_data_url, page_path, ...rest }) => ({
                ...rest,
                is_draft: true,
                page_path: page_path || window.location.pathname,
                screenshot_data_url:
                    screenshot_data_url && screenshot_data_url.length <= 180000 ? screenshot_data_url : null,
            }));

        const payload: StoredQaDraft = {
            pathname: window.location.pathname,
            title,
            description,
            severity,
            selectedErrorItems,
            wasPicking: isPicking,
            targets: commentedOnly,
            updatedAt: Date.now(),
        };

        try {
            window.localStorage.setItem(QA_DRAFT_STORAGE_KEY, JSON.stringify(payload));
            setHasSavedDraft(true);
        } catch {
            try {
                window.localStorage.setItem(
                    QA_DRAFT_STORAGE_KEY,
                    JSON.stringify({
                        ...payload,
                        targets: commentedOnly.map(({ screenshot_data_url: _s, ...r }) => r),
                    }),
                );
                setHasSavedDraft(true);
            } catch {
                // Ignore storage failure.
            }
        }
    }, [description, isPicking, pickedTargets, selectedErrorItems, severity, title]);

    const loadMyReports = async () => {
        setMenuOpen(false);
        setMyReportsOpen(true);
        setLoadingMyReports(true);
        try {
            const res = await axios.get<{ items: MyReportSummary[] }>(config.myReportsUrl || '/_qa/my-reports');
            setMyReports(Array.isArray(res.data?.items) ? res.data.items : []);
        } catch {
            setMyReports([]);
        } finally {
            setLoadingMyReports(false);
        }
    };

    const handleMyReportAction = async (reportId: number, action: 'verify' | 'reopen') => {
        try {
            const csrfToken = csrfTokenFromDom();
            await axios.post(
                `${config.myReportsUrl || '/_qa/my-reports'}/${reportId}/verify`,
                { action },
                { headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : undefined },
            );
            showNotice(action === 'verify' ? 'Marked fixed & verified!' : 'Issue re-opened for developers.');
            await loadMyReports();
        } catch {
            showNotice('Could not update report status.');
        }
    };

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        const dataUrl = await readImageFileAsDataUrl(file);
        if (dataUrl) {
            captureGenRef.current++;
            setCapturingShot(false);
            setShotTimeoutNote(null);
            setScreenshotUrl(dataUrl);
            setRawScreenshotUrl(dataUrl);
            setStudioInitialUrl(dataUrl);
        }
        event.target.value = '';
    };

    const recentNetwork = getCapturedNetworkCalls();
    const recentErrors = getCapturedConsoleErrors(true);
    const actionableCalls = getFailedNetworkCalls(false);
    const backgroundCalls = recentNetwork.filter((c) => c.tier === 'background');
    const actionableConsole = getCapturedConsoleErrors(false);
    const failedCount = actionableCalls.length + actionableConsole.length;
    const backgroundCount = backgroundCalls.length + recentErrors.filter((e) => e.tier === 'background').length;
    const hasBlockedPinControl = pickedTargets.some((t) =>
        Boolean(t.control_state?.disabled || t.control_state?.validation_message || (t.control_state?.form_invalid_fields?.length ?? 0) > 0),
    );
    const autoTelemetryTriggered = failedCount > 0 || hasBlockedPinControl || selectedErrorItems.length > 0;
    const includeTelemetry = telemetryOverride ?? autoTelemetryTriggered;

    const allErrorChips: QaErrorChip[] = (() => {
        const chipMap = new Map<string, { baseKey: string; count: number; isBackground: boolean }>();
        const addChip = (baseKey: string, count: number, isBackground: boolean) => {
            const existing = chipMap.get(baseKey);
            if (existing) {
                existing.count += count;
            } else {
                chipMap.set(baseKey, { baseKey, count, isBackground });
            }
        };

        actionableCalls.forEach((c) => addChip(`${c.method} ${c.url} (${c.status ?? 'ERR'})`, c.count ?? 1, false));
        actionableConsole.forEach((e) => addChip(`Console ${e.level}: ${e.message.slice(0, 70)}`, e.count ?? 1, false));
        backgroundCalls.forEach((c) => addChip(`[BG] ${c.method} ${c.url} (${c.status ?? 'ERR'})`, c.count ?? 1, true));

        return Array.from(chipMap.values()).map((entry) => ({
            baseKey: entry.baseKey,
            label: `${entry.baseKey}${entry.count > 1 ? ` ×${entry.count}` : ''}`,
            isBackground: entry.isBackground,
        }));
    })();

    const toggleErrorSelection = (baseKey: string) => {
        setSelectedErrorItems((prev) =>
            prev.includes(baseKey) ? prev.filter((item) => item !== baseKey) : [...prev, baseKey],
        );
    };

    const prefillFromFailure = () => {
        const lastFailed = actionableCalls[actionableCalls.length - 1] || backgroundCalls[backgroundCalls.length - 1];
        const lastErr = actionableConsole[actionableConsole.length - 1] || recentErrors[recentErrors.length - 1];
        if (lastFailed) {
            setSeverity((lastFailed.status ?? 0) >= 500 ? 'critical' : 'high');
            setTitle(`${lastFailed.method} ${lastFailed.url} returned HTTP ${lastFailed.status ?? 'ERR'}`);
            if (lastFailed.error_excerpt) {
                setDescription(`API failure captured automatically:\n${lastFailed.error_excerpt}`);
            }
        } else if (lastErr) {
            setSeverity('high');
            setTitle(`Console error on ${currentComponent || window.location.pathname}`);
            setDescription(lastErr.message);
        }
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

        const resolvedSelectedErrors = selectedErrorItems.map((baseKey) => {
            const match = allErrorChips.find((chip) => chip.baseKey === baseKey);
            return match ? match.label : baseKey;
        });

        setSubmitting(true);
        try {
            const cleanTargets = pickedTargets.map(({ uid: _uid, is_draft: _isDraft, page_path: _pagePath, ...rest }) => rest);
            const elementPayload =
                cleanTargets.length > 0 || resolvedSelectedErrors.length > 0
                    ? {
                          ...(cleanTargets[0] ?? {}),
                          targets: cleanTargets,
                          selected_errors: resolvedSelectedErrors,
                      }
                    : null;

            const payload = {
                title: title.trim(),
                description: description.trim() || null,
                severity,
                category: 'bug',
                page_url: window.location.href,
                route_name: currentRouteName || null,
                inertia_component: currentComponent || null,
                request_id: getLastRequestId(),
                reporter_name: config.reporter ? undefined : guestName.trim() || null,
                reporter_email: config.reporter ? undefined : guestEmail.trim() || null,
                device_context: collectDeviceContext(),
                element_context: elementPayload,
                page_state: collectRedactedPageState(currentComponent, pageProps),
                include_telemetry: includeTelemetry,
                console_errors: includeTelemetry ? getCapturedConsoleErrors(true) : [],
                network_calls: includeTelemetry ? getCapturedNetworkCalls() : [],
                screenshot_data_url: screenshotUrl,
            };

            let csrfToken = csrfTokenFromDom();
            if (!csrfToken) {
                try {
                    const csrfRes = await axios.get<{ csrf_token?: string }>(config.csrfUrl || '/_qa/csrf');
                    csrfToken = csrfRes.data?.csrf_token || '';
                } catch {
                    // Proceed cleanly if CSRF endpoint unavailable.
                }
            }

            const res = await axios.post(config.submitUrl || '/_qa/reports', payload, {
                headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : undefined,
            });

            const reference = String(res.data?.reference || 'QA-NEW');
            const id = Number(res.data?.id || 0);
            const prompt = canViewAgentTools
                ? buildQuickAgentPrompt({
                      reference,
                      title: title.trim(),
                      description: description.trim(),
                      severity,
                      url: window.location.href,
                      component: currentComponent,
                      targets: pickedTargets,
                      selectedErrors: resolvedSelectedErrors,
                  })
                : null;

            setSubmittedReceipt({ id, reference, prompt });
            clearAllDraftData();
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

    const shadowContent = (
        <div data-qa-reporter-ignore="true" className="font-sans">
            {toastBanner && (
                <div className="qa-animate-in pointer-events-auto fixed bottom-20 right-4 z-[2147483640] rounded-xl border border-white/15 bg-black/95 px-3.5 py-2 text-xs font-medium text-white shadow-2xl">
                    {toastBanner}
                </div>
            )}

            {/* Lazy Picker Overlay + Dock (loaded only while actively picking) */}
            {isPicking && (
                <Suspense fallback={null}>
                    <LazyPickerLayer
                        isPicking={isPicking}
                        pickedTargets={pickedTargets}
                        pickedDomElementsRef={pickedDomElementsRef}
                        onUpdatePickedTargets={setPickedTargets}
                        onExitPicking={() => setIsPicking(false)}
                        onOpenComposer={() => openReportModal()}
                        onShowNotice={showNotice}
                    />
                </Suspense>
            )}

            {/* Floating Launcher Pill */}
            <div className="pointer-events-auto fixed bottom-4 right-4 z-[99990] flex flex-col items-end gap-2">
                {menuOpen && (
                    <div className="qa-animate-in w-56 rounded-2xl border border-white/15 bg-black/95 p-1.5 shadow-2xl backdrop-blur-md text-xs text-white">
                        <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                            <span>QA · {config.environment || 'staging'}</span>
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                DEV/QA
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => openReportModal()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-zinc-100 hover:bg-white/10 cursor-pointer"
                        >
                            <Camera className="h-3.5 w-3.5 text-rose-400" />
                            <span>Report Issue</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setMenuOpen(false);
                                setIsPicking(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-zinc-100 hover:bg-white/10 cursor-pointer"
                        >
                            <Crosshair className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Pick &amp; Annotate</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void loadMyReports()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-zinc-100 hover:bg-white/10 cursor-pointer"
                        >
                            <ClipboardList className="h-3.5 w-3.5 text-amber-400" />
                            <span>My Reports</span>
                        </button>
                        {canViewAgentTools && (
                            <a
                                href={config.triageUrl || '/_qa'}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => setMenuOpen(false)}
                                className="m-0 flex w-full items-center justify-between rounded-xl bg-transparent px-2.5 py-2 font-medium text-zinc-100 no-underline hover:bg-white/10"
                            >
                                <span className="flex items-center gap-2">
                                    <Shield className="h-3.5 w-3.5 text-emerald-400" />
                                    <span>Open QA Board</span>
                                </span>
                                <ExternalLink className="h-3 w-3 opacity-60" />
                            </a>
                        )}
                    </div>
                )}

                <div className="flex items-center overflow-hidden rounded-full border border-white/15 bg-black text-white shadow-xl">
                    <button
                        type="button"
                        onClick={() => openReportModal()}
                        title="Report a Problem (Alt+Shift+Q)"
                        className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold hover:bg-zinc-900 transition-colors cursor-pointer"
                    >
                        <Bug className="h-3.5 w-3.5 text-rose-400" />
                        <span className="hidden sm:inline">Report Issue</span>
                        {hasSavedDraft && (
                            <span className="ml-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.2 text-[10px] font-semibold text-amber-300">
                                Draft
                            </span>
                        )}
                        {(failedCount > 0 || recentErrors.length > 0) && (
                            <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                                {failedCount + recentErrors.length}
                            </span>
                        )}
                    </button>
                    <div className="h-4 w-px bg-white/15" />
                    <button
                        type="button"
                        onClick={() => {
                            setMenuOpen(false);
                            setIsPicking((prev) => !prev);
                        }}
                        title="Pick Element / React Component"
                        className="px-2.5 py-2 hover:bg-zinc-900 transition-colors cursor-pointer"
                    >
                        <Crosshair className={`h-3.5 w-3.5 ${isPicking ? 'text-emerald-400' : 'text-zinc-300'}`} />
                    </button>
                    <div className="h-4 w-px bg-white/15" />
                    <button
                        type="button"
                        onClick={() => setMenuOpen((prev) => !prev)}
                        title="QA Menu"
                        className="px-2.5 py-2 text-[11px] font-bold text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
                    >
                        ···
                    </button>
                </div>
            </div>

            {/* Lazy Floating Composer Panel */}
            {isOpen && (
                <Suspense fallback={null}>
                    <LazyComposerPanel
                        config={config}
                        currentComponent={currentComponent}
                        canViewAgentTools={canViewAgentTools}
                        hasSavedDraft={hasSavedDraft}
                        submittedReceipt={submittedReceipt}
                        copiedPrompt={copiedPrompt}
                        errorMsg={errorMsg}
                        failedCount={failedCount}
                        backgroundCount={backgroundCount}
                        showBackgroundErrors={showBackgroundErrors}
                        allErrorChips={allErrorChips}
                        selectedErrorItems={selectedErrorItems}
                        title={title}
                        severity={severity}
                        guestName={guestName}
                        guestEmail={guestEmail}
                        description={description}
                        pickedTargets={pickedTargets}
                        screenshotUrl={screenshotUrl}
                        capturingShot={capturingShot}
                        shotTimeoutNote={shotTimeoutNote}
                        breadcrumbCount={getCapturedBreadcrumbs().length}
                        recentErrorsCount={recentErrors.length}
                        includeTelemetry={includeTelemetry}
                        autoTelemetryTriggered={autoTelemetryTriggered}
                        submitting={submitting}
                        onClose={() => setIsOpen(false)}
                        onStartPicking={() => {
                            setIsOpen(false);
                            setIsPicking(true);
                        }}
                        onToggleTelemetry={() => setTelemetryOverride((prev) => !(prev ?? autoTelemetryTriggered))}
                        onCopyPrompt={(text) => {
                            void navigator.clipboard?.writeText(text);
                            setCopiedPrompt(true);
                            window.setTimeout(() => setCopiedPrompt(false), 2000);
                        }}
                        onReportAnother={() => setSubmittedReceipt(null)}
                        onSubmit={handleSubmit}
                        onToggleBackgroundErrors={() => setShowBackgroundErrors((p) => !p)}
                        onPrefillFailure={prefillFromFailure}
                        onToggleErrorChip={toggleErrorSelection}
                        onTitleChange={setTitle}
                        onSeverityChange={setSeverity}
                        onGuestNameChange={setGuestName}
                        onGuestEmailChange={setGuestEmail}
                        onDescriptionChange={setDescription}
                        onClearTargets={() => {
                            setPickedTargets([]);
                            pickedDomElementsRef.current.clear();
                        }}
                        onRemoveTarget={(idx, uid) => {
                            if (uid) {
                                pickedDomElementsRef.current.delete(uid);
                            }
                            setPickedTargets((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        onUpdateTargetNote={(idx, note) => {
                            setPickedTargets((prev) => prev.map((t, i) => (i === idx ? { ...t, note } : t)));
                        }}
                        onOpenStudio={() => {
                            if (screenshotUrl) {
                                setStudioInitialUrl(screenshotUrl);
                                setStudioOpen(true);
                            }
                        }}
                        onUploadFile={handleFileUpload}
                        onRemoveScreenshot={() => {
                            setScreenshotUrl(null);
                            setStudioInitialUrl(null);
                        }}
                        onSkipCapture={() => {
                            captureGenRef.current++;
                            setCapturingShot(false);
                        }}
                        onTriggerScreenshot={triggerBackgroundScreenshot}
                        onClearDraft={clearAllDraftData}
                    />
                </Suspense>
            )}

            {/* Lazy Fullscreen Annotate Studio */}
            {studioOpen && studioInitialUrl && (
                <Suspense fallback={null}>
                    <LazyAnnotateStudio
                        initialUrl={studioInitialUrl}
                        rawUrl={rawScreenshotUrl}
                        onApply={(annotated) => {
                            setScreenshotUrl(annotated);
                            setStudioOpen(false);
                        }}
                        onClose={() => setStudioOpen(false)}
                    />
                </Suspense>
            )}

            {/* 1-Click Crash Report Toast */}
            {crashBanner && !isOpen && (
                <div className="qa-animate-in pointer-events-auto fixed bottom-16 right-4 z-[99995] flex max-w-sm items-center gap-2.5 rounded-2xl border border-rose-500/40 bg-black/95 p-3 text-xs text-white shadow-2xl">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                    <div className="min-w-0 flex-1">
                        <div className="font-bold text-rose-300">
                            {crashBanner.kind === 'api_500' ? 'Server Error Detected' : 'Runtime Exception Detected'}
                        </div>
                        <div className="truncate text-[11px] text-zinc-300">{crashBanner.summary}</div>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            const captured = crashBanner;
                            setCrashBanner(null);
                            setSeverity(captured.kind === 'api_500' ? 'critical' : 'high');
                            setTitle(captured.summary.slice(0, 120));
                            if (captured.detail) {
                                setDescription(captured.detail);
                            }
                            openReportModal();
                        }}
                        className="shrink-0 rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500 cursor-pointer"
                    >
                        Report
                    </button>
                    <button
                        type="button"
                        onClick={() => setCrashBanner(null)}
                        className="rounded-lg p-1 text-zinc-400 hover:text-white cursor-pointer"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {/* Lazy My Submitted Reports Drawer */}
            {myReportsOpen && (
                <Suspense fallback={null}>
                    <LazyMyReportsModal
                        loading={loadingMyReports}
                        items={myReports}
                        onClose={() => setMyReportsOpen(false)}
                        onAction={(id, action) => void handleMyReportAction(id, action)}
                    />
                </Suspense>
            )}
        </div>
    );

    return (
        <div
            ref={shadowHostRef}
            data-qa-reporter-ignore="true"
            style={{
                position: 'fixed',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 2147483647,
            }}
        >
            {shadowMountNode ? createPortal(shadowContent, shadowMountNode) : null}
        </div>
    );
}
