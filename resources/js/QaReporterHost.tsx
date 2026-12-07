import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    ArrowUpRight,
    Bug,
    Camera,
    Check,
    CheckCircle2,
    ClipboardList,
    Copy,
    Crosshair,
    ExternalLink,
    EyeOff,
    FileCode2,
    Loader2,
    Lock,
    MessageSquare,
    MonitorPlay,
    Pencil,
    RotateCcw,
    Send,
    Shield,
    Square,
    Trash2,
    Type,
    Undo2,
    Unlock,
    Upload,
    Video,
    X,
} from 'lucide-react';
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
import {
    formatReactGrabSnippet,
    inspectDomElement,
    normalizeHoverTarget,
    peekElementHoverMeta,
    type PickedElementContext,
} from './element-inspector';
import {
    captureBrowserTabFrame,
    captureElementScreenshot,
    captureViewportPng,
    readImageFileAsDataUrl,
    startTabVideoRecording,
    type TabRecorderHandle,
} from './screenshot';

interface HostProps {
    config: QaReporterConfig;
    currentComponent?: string;
    currentRouteName?: string | null;
    pageProps?: Record<string, unknown>;
}

type AnnotationTool = 'arrow' | 'rect' | 'text' | 'redact' | 'pen';
type AnnotationColor = '#ef4444' | '#f59e0b' | '#2563eb' | '#10b981';

const GUEST_STORAGE_KEY = 'qa_reporter_guest_identity';
const QA_DRAFT_STORAGE_KEY = 'qa_reporter_comment_draft_v1';

interface StoredQaDraft {
    pathname: string;
    title: string;
    description: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    selectedErrorItems: string[];
    wasPicking: boolean;
    targets: PickedTargetItem[];
    updatedAt: number;
}

function hasDraftCommentsOrText(targets: PickedTargetItem[], titleVal: string, descVal: string): boolean {
    return (
        targets.some((t) => Boolean(t.note && t.note.trim())) ||
        titleVal.trim().length > 0 ||
        descVal.trim().length > 0
    );
}

function formatFriendlyTargetLabel(item: PickedTargetItem, idx: number): string {
    const cleanText = (item.text || '').replace(/\s+/g, ' ').trim();
    if (cleanText.length > 0) {
        return cleanText.length > 34 ? `${cleanText.slice(0, 34)}…` : cleanText;
    }
    if (item.aria_label && item.aria_label.trim()) {
        return item.aria_label.trim().slice(0, 34);
    }
    return `Selected Element #${idx + 1}`;
}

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
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function guessEditorFileFromComponent(component?: string): string | null {
    if (!component) {
        return null;
    }
    if (component.startsWith('http/') || component.startsWith('blade:')) {
        return 'resources/views/errors/shared.blade.php (or Blade template)';
    }
    if (component.startsWith('qa-reporter/')) {
        return `packages/qa-reporter/resources/js/Qa${component.slice('qa-reporter/'.length)}.tsx`;
    }
    return `resources/js/pages/${component}.tsx`;
}

type PickedTargetItem = PickedElementContext & {
    uid?: string;
    note?: string;
    screenshot_data_url?: string | null;
};

function buildQuickAgentPrompt(params: {
    reference: string;
    title: string;
    description: string;
    severity: string;
    url: string;
    component?: string;
    targets: PickedTargetItem[];
    selectedErrors: string[];
}): string {
    const editorFile = guessEditorFileFromComponent(params.component);
    const lines = [
        `# ${params.reference}: ${params.title}`,
        `- Severity: ${params.severity} | URL: ${params.url}`,
    ];
    if (editorFile) {
        lines.push(`- Editor Page File: ${editorFile}`);
    }
    if (params.description.trim()) {
        lines.push('', '## Description', params.description.trim());
    }
    if (params.targets.length > 0) {
        lines.push('', `## Selected Targets (${params.targets.length})`);
        params.targets.forEach((t, idx) => {
            lines.push(`### Target #${idx + 1}${t.note ? ` — ${t.note}` : ''}`);
            lines.push('```text', formatReactGrabSnippet(t), '```');
        });
    }
    if (params.selectedErrors.length > 0) {
        lines.push('', '## Attached Errors');
        params.selectedErrors.forEach((errLine) => lines.push(`- ${errLine}`));
    }
    const actionableCalls = getFailedNetworkCalls(false);
    if (actionableCalls.length > 0) {
        lines.push('', '## Failed API Calls', '```json', JSON.stringify(actionableCalls.slice(-8), null, 2), '```');
    }
    const actionableErrors = getCapturedConsoleErrors(false);
    if (actionableErrors.length > 0) {
        lines.push('', '## Console Errors', '```json', JSON.stringify(actionableErrors.slice(-6), null, 2), '```');
    }
    lines.push('', `> Run \`php artisan qa:show ${params.reference}\` or inspect via QA Reporter MCP for exact file lines & backend trace.`);
    return lines.join('\n');
}

function drawCanvasArrow(
    ctx: CanvasRenderingContext2D,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    lineWidth: number,
): void {
    const headLength = Math.max(16, lineWidth * 4.5);
    const angle = Math.atan2(toY - fromY, toX - fromX);
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLength * Math.cos(angle - Math.PI / 6), toY - headLength * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLength * Math.cos(angle + Math.PI / 6), toY - headLength * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
}

function drawCanvasCalloutText(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    color: string,
    canvasWidth: number,
): void {
    const fontSize = Math.max(15, Math.round(canvasWidth / 72));
    ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = 12;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + 14;
    const clampedX = Math.max(8, Math.min(x, canvasWidth - boxW - 8));
    const clampedY = Math.max(boxH + 8, y);

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(clampedX, clampedY - boxH, boxW, boxH, 8);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, clampedX + padX, clampedY - boxH / 2);
}

function applyRedactBlock(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
): void {
    if (w < 4 || h < 4) {
        return;
    }
    const block = 14;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#1e293b';
    for (let px = x; px < x + w; px += block * 2) {
        for (let py = y; py < y + h; py += block * 2) {
            ctx.fillRect(px, py, Math.min(block, x + w - px), Math.min(block, y + h - py));
        }
    }
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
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
    const [isFrozen, setIsFrozen] = useState(false);
    const [activeTargetLabel, setActiveTargetLabel] = useState<string>('');

    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('medium');
    const [guestName, setGuestName] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().name : ''));
    const [guestEmail, setGuestEmail] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().email : ''));
    const [pickedTargets, setPickedTargets] = useState<PickedTargetItem[]>([]);
    const [editingTargetIdx, setEditingTargetIdx] = useState<number | null>(null);
    const [showTargetsDrawer, setShowTargetsDrawer] = useState(false);
    const [hasSavedDraft, setHasSavedDraft] = useState(false);
    const [selectedErrorItems, setSelectedErrorItems] = useState<string[]>([]);
    const [showBackgroundErrors, setShowBackgroundErrors] = useState(false);
    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    const [rawScreenshotUrl, setRawScreenshotUrl] = useState<string | null>(null);

    // Roomy Fullscreen Studio Annotator state
    const [studioOpen, setStudioOpen] = useState(false);
    const [studioDraftUrl, setStudioDraftUrl] = useState<string | null>(null);
    const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('arrow');
    const [annotationColor, setAnnotationColor] = useState<AnnotationColor>('#ef4444');
    const [annotationHistory, setAnnotationHistory] = useState<string[]>([]);
    const [pendingTextAnchor, setPendingTextAnchor] = useState<{ xPct: number; yPct: number; cx: number; cy: number } | null>(null);
    const [calloutText, setCalloutText] = useState('');

    const [submitting, setSubmitting] = useState(false);
    const [capturingShot, setCapturingShot] = useState(false);
    const [shotTimeoutNote, setShotTimeoutNote] = useState<string | null>(null);
    const [videoDataUrl, setVideoDataUrl] = useState<string | null>(null);
    const [isRecordingClip, setIsRecordingClip] = useState(false);
    const [recordSeconds, setRecordSeconds] = useState(0);
    const [crashBanner, setCrashBanner] = useState<CrashSignal | null>(null);
    const [myReportsOpen, setMyReportsOpen] = useState(false);
    const [loadingMyReports, setLoadingMyReports] = useState(false);
    const [myReports, setMyReports] = useState<
        Array<{
            id: number;
            reference: string;
            title: string;
            status: string;
            severity: string;
            resolution_notes?: string | null;
            resolved_by?: string | null;
            created_at?: string | null;
        }>
    >([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [toastBanner, setToastBanner] = useState<string | null>(null);
    const [submittedReceipt, setSubmittedReceipt] = useState<{
        id: number;
        reference: string;
        prompt: string;
    } | null>(null);
    const [copiedPrompt, setCopiedPrompt] = useState(false);

    // 60fps imperative refs for picker highlight
    const overlayBoxRef = useRef<HTMLDivElement | null>(null);
    const overlayBadgeRef = useRef<HTMLDivElement | null>(null);
    const badgeCompRef = useRef<HTMLSpanElement | null>(null);
    const badgeSelRef = useRef<HTMLSpanElement | null>(null);
    const badgeDimRef = useRef<HTMLSpanElement | null>(null);
    const currentHoverElementRef = useRef<Element | null>(null);
    const pickedDomElementsRef = useRef<Map<string, Element>>(new Map());
    const pinnedBoxDomRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const childHistoryRef = useRef<Element[]>([]);
    const pinnedChildHistoryRef = useRef<Map<string, Element[]>>(new Map());
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
    const frozenRef = useRef(false);
    const rafIdRef = useRef<number | null>(null);
    const scrollSyncRafRef = useRef<number | null>(null);
    const draftHydratedRef = useRef(false);
    const captureGenRef = useRef(0);
    const recorderRef = useRef<TabRecorderHandle | null>(null);
    const recordTimerRef = useRef<number | null>(null);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);
    const drawOriginRef = useRef<{ x: number; y: number } | null>(null);
    const drawSnapshotRef = useRef<ImageData | null>(null);

    useEffect(() => {
        frozenRef.current = isFrozen;
    }, [isFrozen]);

    useEffect(() => {
        return subscribeCrashSignals((signal) => {
            if (!isOpen) {
                setCrashBanner(signal);
            }
        });
    }, [isOpen]);

    const loadMyReports = async () => {
        setMenuOpen(false);
        setMyReportsOpen(true);
        setLoadingMyReports(true);
        try {
            const res = await axios.get<{ items?: typeof myReports }>(config.myReportsUrl || '/_qa/my-reports');
            setMyReports(res.data?.items ?? []);
        } catch {
            showNotice('Could not load your submitted reports.');
        } finally {
            setLoadingMyReports(false);
        }
    };

    const handleMyReportAction = async (reportId: number, action: 'verify' | 'reopen') => {
        try {
            let token = csrfTokenFromDom();
            if (!token && config.csrfUrl) {
                const csrfRes = await axios.get<{ csrf_token?: string }>(config.csrfUrl);
                token = csrfRes.data?.csrf_token || '';
            }
            const base = (config.myReportsUrl || '/_qa/my-reports').replace(/\/$/, '');
            const res = await axios.post<{ report?: { status: string } }>(
                `${base}/${reportId}/verify`,
                { action },
                { headers: token ? { 'X-CSRF-TOKEN': token } : undefined },
            );
            const nextStatus = res.data?.report?.status || (action === 'verify' ? 'verified' : 'open');
            setMyReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status: nextStatus } : r)));
            showNotice(action === 'verify' ? 'Marked as Verified!' : 'Re-opened issue for review.');
        } catch {
            showNotice('Could not update report status.');
        }
    };

    const showNotice = useCallback((msg: string) => {
        setToastBanner(msg);
        window.setTimeout(() => {
            setToastBanner((prev) => (prev === msg ? null : prev));
        }, 3200);
    }, []);

    const hidePickerOverlay = useCallback(() => {
        if (overlayBoxRef.current) {
            overlayBoxRef.current.style.opacity = '0';
        }
        if (overlayBadgeRef.current) {
            overlayBadgeRef.current.style.opacity = '0';
        }
        currentHoverElementRef.current = null;
        childHistoryRef.current = [];
        setActiveTargetLabel('');
    }, []);

    const paintTargetOverlay = useCallback((element: Element | null, clearHoverRef = true) => {
        const boxEl = overlayBoxRef.current;
        const badgeEl = overlayBadgeRef.current;
        if (!boxEl || !badgeEl) {
            return;
        }

        if (!element || !document.contains(element) || element.closest('[data-qa-reporter-ignore="true"]')) {
            boxEl.style.opacity = '0';
            badgeEl.style.opacity = '0';
            if (clearHoverRef) {
                currentHoverElementRef.current = null;
            }
            return;
        }

        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) {
            boxEl.style.opacity = '0';
            badgeEl.style.opacity = '0';
            return;
        }

        const meta = peekElementHoverMeta(element);
        const left = Math.max(0, rect.left);
        const top = Math.max(0, rect.top);
        const width = Math.max(4, rect.width);
        const height = Math.max(4, rect.height);

        boxEl.style.opacity = '1';
        boxEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        boxEl.style.width = `${Math.round(width)}px`;
        boxEl.style.height = `${Math.round(height)}px`;

        if (badgeCompRef.current) {
            const readableComp = meta.componentName && meta.componentName.length > 2 ? meta.componentName : null;
            badgeCompRef.current.textContent = readableComp ? `<${readableComp}>` : `<${meta.tag}>`;
        }
        if (badgeSelRef.current) {
            badgeSelRef.current.textContent = meta.shortSelector;
        }
        if (badgeDimRef.current) {
            badgeDimRef.current.textContent = `${Math.round(rect.width)}×${Math.round(rect.height)}`;
        }

        const badgeHeight = badgeEl.offsetHeight || 22;
        const badgeWidth = Math.min(badgeEl.offsetWidth || 260, window.innerWidth - 16);
        const gap = 4;

        let badgeTop = top - badgeHeight - gap;
        if (badgeTop < 8) {
            const belowTop = top + height + gap;
            badgeTop = belowTop + badgeHeight <= window.innerHeight - 56 ? belowTop : 8;
        }

        const badgeLeft = Math.max(10, Math.min(left, window.innerWidth - badgeWidth - 10));

        badgeEl.style.opacity = '1';
        badgeEl.style.transform = `translate3d(${Math.round(badgeLeft)}px, ${Math.round(badgeTop)}px, 0)`;

        currentHoverElementRef.current = element;
        if (frozenRef.current) {
            setActiveTargetLabel(`${meta.componentName ? `<${meta.componentName}> ` : ''}${meta.shortSelector}`);
        }
    }, []);

    const syncPinnedOverlays = useCallback(() => {
        pinnedBoxDomRefs.current.forEach((boxEl, uid) => {
            const targetEl = pickedDomElementsRef.current.get(uid);
            if (!targetEl || !document.contains(targetEl)) {
                boxEl.style.opacity = '0';
                return;
            }
            const rect = targetEl.getBoundingClientRect();
            const outOfViewport = rect.bottom < -40 || rect.top > window.innerHeight + 40;
            boxEl.style.opacity = outOfViewport ? '0' : '1';
            boxEl.style.transform = `translate3d(${Math.round(rect.left)}px, ${Math.round(rect.top)}px, 0)`;
            boxEl.style.width = `${Math.max(8, Math.round(rect.width))}px`;
            boxEl.style.height = `${Math.max(8, Math.round(rect.height))}px`;
        });
    }, []);

    const replacePinnedTargetElement = useCallback(
        (targetIdx: number, nextEl: Element) => {
            const existing = pickedTargets[targetIdx];
            if (!existing || !document.contains(nextEl)) {
                return;
            }
            const uid = existing.uid || `qa-t-${Date.now()}`;
            pickedDomElementsRef.current.set(uid, nextEl);
            const updatedInfo = inspectDomElement(nextEl);
            setPickedTargets((prev) =>
                prev.map((t, i) => (i === targetIdx ? { ...updatedInfo, uid, note: t.note, screenshot_data_url: t.screenshot_data_url } : t)),
            );
            window.requestAnimationFrame(syncPinnedOverlays);
            void captureElementScreenshot(nextEl).then((shot) => {
                if (!shot) {
                    return;
                }
                setPickedTargets((prev) => prev.map((t) => (t.uid === uid ? { ...t, screenshot_data_url: shot } : t)));
            });
        },
        [pickedTargets, syncPinnedOverlays],
    );

    const stepTargetParent = useCallback(() => {
        if (!isFrozen && (editingTargetIdx !== null || pickedTargets.length > 0)) {
            const targetIdx = editingTargetIdx ?? pickedTargets.length - 1;
            const targetItem = pickedTargets[targetIdx];
            const uid = targetItem?.uid;
            const el = uid ? pickedDomElementsRef.current.get(uid) : null;
            const parent = el?.parentElement;
            if (uid && el && parent && parent !== document.body && parent !== document.documentElement) {
                const stack = pinnedChildHistoryRef.current.get(uid) || [];
                stack.push(el);
                pinnedChildHistoryRef.current.set(uid, stack);
                replacePinnedTargetElement(targetIdx, parent);
                return;
            }
        }

        const current = currentHoverElementRef.current;
        if (!current) {
            return;
        }
        const parent = current.parentElement;
        if (!parent || parent === document.body || parent === document.documentElement) {
            return;
        }
        childHistoryRef.current.push(current);
        paintTargetOverlay(parent);
    }, [editingTargetIdx, isFrozen, paintTargetOverlay, pickedTargets, replacePinnedTargetElement]);

    const stepTargetChild = useCallback(() => {
        if (!isFrozen && (editingTargetIdx !== null || pickedTargets.length > 0)) {
            const targetIdx = editingTargetIdx ?? pickedTargets.length - 1;
            const targetItem = pickedTargets[targetIdx];
            const uid = targetItem?.uid;
            const stack = uid ? pinnedChildHistoryRef.current.get(uid) : null;
            const prevEl = stack?.pop();
            if (uid && prevEl && document.contains(prevEl)) {
                replacePinnedTargetElement(targetIdx, prevEl);
                return;
            }
        }

        const prev = childHistoryRef.current.pop();
        if (prev && document.contains(prev)) {
            paintTargetOverlay(prev);
        }
    }, [editingTargetIdx, isFrozen, paintTargetOverlay, pickedTargets, replacePinnedTargetElement]);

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
                    setStudioDraftUrl(shot);
                } else {
                    setShotTimeoutNote('Auto-capture skipped or timed out — paste (Ctrl+V), upload, or use Capture Tab.');
                }
            });
        });
    }, []);

    /**
     * Opens the modal SYNCHRONOUSLY before running screenshot capture so the UI
     * NEVER hangs or feels frozen when clicking "Report Issue".
     */
    const openReportModal = useCallback(
        (targetsOverride?: PickedTargetItem[]) => {
            setMenuOpen(false);
            setIsPicking(false);
            setIsFrozen(false);
            setEditingTargetIdx(null);
            setShowTargetsDrawer(false);
            hidePickerOverlay();
            setSubmittedReceipt(null);
            setErrorMsg(null);
            setStudioOpen(false);
            setAnnotationHistory([]);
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

            // Ditch automatic slow full-viewport screenshots when elements are already pinned & cropped individually.
            if (activeTargets.length === 0 && !screenshotUrl) {
                triggerBackgroundScreenshot();
            } else {
                setCapturingShot(false);
                setShotTimeoutNote(null);
            }
        },
        [hidePickerOverlay, pickedTargets, screenshotUrl, title, triggerBackgroundScreenshot],
    );

    const stopVideoClip = useCallback(async () => {
        if (recordTimerRef.current !== null) {
            window.clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
        }
        const handle = recorderRef.current;
        recorderRef.current = null;
        setIsRecordingClip(false);
        if (!handle) {
            return;
        }
        const dataUrl = await handle.stop();
        if (dataUrl) {
            setVideoDataUrl(dataUrl);
            showNotice('Recorded screen clip attached.');
        }
        openReportModal();
    }, [openReportModal, showNotice]);

    const startVideoClip = async () => {
        setMenuOpen(false);
        const handle = await startTabVideoRecording();
        if (!handle) {
            showNotice('Screen recording cancelled or unsupported in this browser.');
            return;
        }
        recorderRef.current = handle;
        setIsRecordingClip(true);
        setRecordSeconds(0);
        recordTimerRef.current = window.setInterval(() => {
            setRecordSeconds((prev) => {
                if (prev >= 44) {
                    void stopVideoClip();
                    return 45;
                }
                return prev + 1;
            });
        }, 1000);
    };

    const handleSelectHoveredTarget = useCallback(
        (target: Element, copyOnly: boolean) => {
            const info = inspectDomElement(target);

            if (copyOnly) {
                setIsPicking(false);
                setIsFrozen(false);
                hidePickerOverlay();
                const snippet = formatReactGrabSnippet(info);
                void navigator.clipboard?.writeText(snippet);
                showNotice('Copied React/DOM target context to clipboard.');
                return;
            }

            const uid = `qa-t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            pickedDomElementsRef.current.set(uid, target);

            const item: PickedTargetItem = {
                ...info,
                uid,
                screenshot_data_url: null,
            };

            setPickedTargets((prev) => {
                const next = [...prev, item];
                setEditingTargetIdx(next.length - 1);
                setShowTargetsDrawer(false);
                return next;
            });

            // Capture an individual component-cropped screenshot asynchronously without blocking clicks/typing.
            void captureElementScreenshot(target).then((shot) => {
                if (!shot) {
                    return;
                }
                setPickedTargets((prev) =>
                    prev.map((t) => (t.uid === uid ? { ...t, screenshot_data_url: shot } : t)),
                );
            });
        },
        [hidePickerOverlay, showNotice],
    );

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'q') {
                event.preventDefault();
                openReportModal();
                return;
            }

            if (studioOpen && event.key === 'Escape') {
                event.preventDefault();
                setPendingTextAnchor(null);
                setStudioOpen(false);
                return;
            }

            if (!isPicking) {
                if (event.key === 'Escape' && (isOpen || menuOpen) && !studioOpen) {
                    event.preventDefault();
                    setMenuOpen(false);
                    setIsOpen(false);
                }
                return;
            }

            const eventTargetEl = event.target as HTMLElement | null;
            const isTypingInInlineComment = Boolean(
                eventTargetEl?.closest('[data-qa-reporter-ignore="true"] input, [data-qa-reporter-ignore="true"] textarea'),
            );
            if (isTypingInInlineComment) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    setEditingTargetIdx(null);
                }
                return;
            }

            if (event.key === 'Escape') {
                event.preventDefault();
                if (editingTargetIdx !== null) {
                    setEditingTargetIdx(null);
                    return;
                }
                setIsPicking(false);
                setIsFrozen(false);
                hidePickerOverlay();
                return;
            }

            if (event.key.toLowerCase() === 'f') {
                event.preventDefault();
                setIsFrozen((prev) => {
                    const next = !prev;
                    frozenRef.current = next;
                    if (next && currentHoverElementRef.current) {
                        const meta = peekElementHoverMeta(currentHoverElementRef.current);
                        setActiveTargetLabel(`${meta.componentName ? `<${meta.componentName}> ` : ''}${meta.shortSelector}`);
                    } else if (!next) {
                        setActiveTargetLabel('');
                    }
                    return next;
                });
                return;
            }

            if (event.key === 'ArrowUp' || event.key === '[') {
                event.preventDefault();
                stepTargetParent();
                return;
            }

            if (event.key === 'ArrowDown' || event.key === ']') {
                event.preventDefault();
                stepTargetChild();
                return;
            }

            if (event.key === 'Enter' && currentHoverElementRef.current) {
                event.preventDefault();
                handleSelectHoveredTarget(currentHoverElementRef.current, event.shiftKey);
            }
        };

        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [editingTargetIdx, handleSelectHoveredTarget, hidePickerOverlay, isOpen, isPicking, menuOpen, openReportModal, stepTargetChild, stepTargetParent, studioOpen]);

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
                            captureGenRef.current++;
                            setCapturingShot(false);
                            setShotTimeoutNote(null);
                            setScreenshotUrl(dataUrl);
                            setRawScreenshotUrl(dataUrl);
                            setStudioDraftUrl(dataUrl);
                            setAnnotationHistory([]);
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
            hidePickerOverlay();
            return;
        }

        const schedulePaintFromPoint = (clientX: number, clientY: number) => {
            lastPointerRef.current = { x: clientX, y: clientY };
            if (rafIdRef.current !== null || frozenRef.current) {
                return;
            }

            rafIdRef.current = window.requestAnimationFrame(() => {
                rafIdRef.current = null;
                const pt = lastPointerRef.current;
                if (!pt || frozenRef.current) {
                    return;
                }

                const rawEl = document.elementFromPoint(pt.x, pt.y);
                if (!rawEl) {
                    paintTargetOverlay(null, true);
                    return;
                }
                if (rawEl.closest('[data-qa-reporter-ignore="true"]')) {
                    paintTargetOverlay(null, false);
                    return;
                }

                const normalized = normalizeHoverTarget(rawEl);
                if (normalized === currentHoverElementRef.current) {
                    return;
                }

                childHistoryRef.current = [];
                paintTargetOverlay(normalized);
            });
        };

        const handlePointerMove = (event: PointerEvent) => {
            schedulePaintFromPoint(event.clientX, event.clientY);
        };

        const handleScrollOrResize = () => {
            if (currentHoverElementRef.current) {
                paintTargetOverlay(currentHoverElementRef.current);
            }
            if (scrollSyncRafRef.current === null) {
                scrollSyncRafRef.current = window.requestAnimationFrame(() => {
                    scrollSyncRafRef.current = null;
                    syncPinnedOverlays();
                });
            }
        };

        const handleWheel = (event: WheelEvent) => {
            if (!event.altKey) {
                return;
            }
            event.preventDefault();
            if (event.deltaY < 0) {
                stepTargetParent();
            } else {
                stepTargetChild();
            }
        };

        const handleClick = (event: MouseEvent) => {
            const eventNode = event.target instanceof Node ? event.target : null;
            const eventEl = eventNode instanceof Element ? eventNode : eventNode?.parentElement ?? null;
            if (eventEl?.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }

            // Ignore keyboard-triggered button activations where coordinates are (0, 0).
            if (event.clientX === 0 && event.clientY === 0 && event.detail === 0) {
                return;
            }

            const rawTarget = document.elementFromPoint(event.clientX, event.clientY);
            if (rawTarget && rawTarget.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            const chosen = currentHoverElementRef.current || (rawTarget ? normalizeHoverTarget(rawTarget) : null);
            if (!chosen) {
                return;
            }

            handleSelectHoveredTarget(chosen, event.shiftKey);
        };

        document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
        document.addEventListener('click', handleClick, true);
        window.addEventListener('scroll', handleScrollOrResize, { capture: true, passive: true });
        window.addEventListener('resize', handleScrollOrResize, { passive: true });
        window.addEventListener('wheel', handleWheel, { capture: true, passive: false });

        syncPinnedOverlays();

        return () => {
            if (rafIdRef.current !== null) {
                window.cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            if (scrollSyncRafRef.current !== null) {
                window.cancelAnimationFrame(scrollSyncRafRef.current);
                scrollSyncRafRef.current = null;
            }
            document.removeEventListener('pointermove', handlePointerMove, true);
            document.removeEventListener('click', handleClick, true);
            window.removeEventListener('scroll', handleScrollOrResize, true);
            window.removeEventListener('resize', handleScrollOrResize);
            window.removeEventListener('wheel', handleWheel, true);
        };
    }, [handleSelectHoveredTarget, hidePickerOverlay, isPicking, paintTargetOverlay, stepTargetChild, stepTargetParent, syncPinnedOverlays]);

    const drawImageToCanvas = useCallback((url: string) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
            return;
        }
        const img = new Image();
        img.onload = () => {
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        };
        img.src = url;
    }, []);

    useEffect(() => {
        if (!studioOpen || !studioDraftUrl) {
            return;
        }
        drawImageToCanvas(studioDraftUrl);
    }, [drawImageToCanvas, studioDraftUrl, studioOpen]);

    const canvasCoords = (event: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * canvas.width,
            y: ((event.clientY - rect.top) / rect.height) * canvas.height,
            xPct: ((event.clientX - rect.left) / rect.width) * 100,
            yPct: ((event.clientY - rect.top) / rect.height) * 100,
        };
    };

    const startDraw = (event: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
            return;
        }

        const pt = canvasCoords(event);

        if (annotationTool === 'text') {
            setPendingTextAnchor({ xPct: pt.xPct, yPct: pt.yPct, cx: pt.x, cy: pt.y });
            setCalloutText('');
            return;
        }

        if (studioDraftUrl) {
            setAnnotationHistory((prev) => [...prev.slice(-14), studioDraftUrl]);
        }

        isDrawingRef.current = true;
        drawOriginRef.current = { x: pt.x, y: pt.y };
        drawSnapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);

        ctx.strokeStyle = annotationColor;
        ctx.fillStyle = `${annotationColor}20`;
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 320));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (annotationTool === 'pen') {
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
        }
    };

    const moveDraw = (event: React.MouseEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current || !canvasRef.current) {
            return;
        }
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return;
        }
        const pt = canvasCoords(event);

        if (annotationTool === 'pen') {
            ctx.lineTo(pt.x, pt.y);
            ctx.stroke();
            return;
        }

        if (!drawOriginRef.current || !drawSnapshotRef.current) {
            return;
        }

        ctx.putImageData(drawSnapshotRef.current, 0, 0);
        const origin = drawOriginRef.current;

        if (annotationTool === 'rect') {
            const x = Math.min(origin.x, pt.x);
            const y = Math.min(origin.y, pt.y);
            ctx.fillRect(x, y, Math.abs(pt.x - origin.x), Math.abs(pt.y - origin.y));
            ctx.strokeRect(x, y, Math.abs(pt.x - origin.x), Math.abs(pt.y - origin.y));
        } else if (annotationTool === 'redact') {
            const x = Math.min(origin.x, pt.x);
            const y = Math.min(origin.y, pt.y);
            applyRedactBlock(ctx, x, y, Math.abs(pt.x - origin.x), Math.abs(pt.y - origin.y));
        } else if (annotationTool === 'arrow') {
            drawCanvasArrow(ctx, origin.x, origin.y, pt.x, pt.y, ctx.lineWidth);
        }
    };

    const commitStudioCanvasSnapshot = () => {
        if (!canvasRef.current) {
            return;
        }
        try {
            const url = canvasRef.current.toDataURL('image/jpeg', 0.88);
            setStudioDraftUrl(url);
        } catch {
            // Keep existing draft if canvas export fails.
        }
    };

    const endDraw = () => {
        if (!isDrawingRef.current || !canvasRef.current) {
            return;
        }
        isDrawingRef.current = false;
        drawOriginRef.current = null;
        drawSnapshotRef.current = null;
        commitStudioCanvasSnapshot();
    };

    const stampCalloutText = () => {
        if (!pendingTextAnchor || !calloutText.trim() || !canvasRef.current) {
            setPendingTextAnchor(null);
            return;
        }
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return;
        }
        if (studioDraftUrl) {
            setAnnotationHistory((prev) => [...prev.slice(-14), studioDraftUrl]);
        }
        drawCanvasCalloutText(ctx, pendingTextAnchor.cx, pendingTextAnchor.cy, calloutText.trim(), annotationColor, canvas.width);
        commitStudioCanvasSnapshot();
        setPendingTextAnchor(null);
        setCalloutText('');
    };

    const handleUndoStudio = () => {
        setAnnotationHistory((prev) => {
            if (prev.length === 0) {
                return prev;
            }
            const next = [...prev];
            const restored = next.pop()!;
            setStudioDraftUrl(restored);
            drawImageToCanvas(restored);
            return next;
        });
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
            setStudioDraftUrl(dataUrl);
            setAnnotationHistory([]);
        }
        event.target.value = '';
    };

    const handleCaptureTabScreen = async () => {
        setIsOpen(false);
        const frame = await captureBrowserTabFrame();
        setIsOpen(true);
        if (frame) {
            captureGenRef.current++;
            setCapturingShot(false);
            setShotTimeoutNote(null);
            setScreenshotUrl(frame);
            setRawScreenshotUrl(frame);
            setStudioDraftUrl(frame);
            setAnnotationHistory([]);
            showNotice('Captured live tab screenshot.');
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
            const cleanTargets = pickedTargets.map(({ uid: _uid, ...rest }) => rest);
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
                console_errors: getCapturedConsoleErrors(true),
                network_calls: getCapturedNetworkCalls(),
                screenshot_data_url: screenshotUrl,
                video_data_url: videoDataUrl,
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
            const prompt = buildQuickAgentPrompt({
                reference,
                title: title.trim(),
                description: description.trim(),
                severity,
                url: window.location.href,
                component: currentComponent,
                targets: pickedTargets,
                selectedErrors: resolvedSelectedErrors,
            });

            setSubmittedReceipt({ id, reference, prompt });
            setTitle('');
            setDescription('');
            setPickedTargets([]);
            pickedDomElementsRef.current.clear();
            pinnedBoxDomRefs.current.clear();
            pinnedChildHistoryRef.current.clear();
            setSelectedErrorItems([]);
            setScreenshotUrl(null);
            setStudioDraftUrl(null);
            setVideoDataUrl(null);
            setStudioOpen(false);
            setAnnotationHistory([]);
            setHasSavedDraft(false);
            try {
                window.localStorage.removeItem(QA_DRAFT_STORAGE_KEY);
            } catch {
                // Ignore storage failure.
            }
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
    const recentErrors = getCapturedConsoleErrors(true);
    const actionableCalls = getFailedNetworkCalls(false);
    const backgroundCalls = recentNetwork.filter((c) => c.tier === 'background');
    const actionableConsole = getCapturedConsoleErrors(false);
    const failedCount = actionableCalls.length + actionableConsole.length;
    const backgroundCount = backgroundCalls.length + recentErrors.filter((e) => e.tier === 'background').length;
    const guessedFile = guessEditorFileFromComponent(currentComponent);

    const allErrorChips = (() => {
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

            const samePage = parsed.pathname === window.location.pathname;
            if (samePage) {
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
                    syncPinnedOverlays();
                }, 140);

                if (parsed.wasPicking) {
                    setIsPicking(true);
                    showNotice(`Draft restored (${hydratedTargets.length} commented pin${hydratedTargets.length === 1 ? '' : 's'}).`);
                }
            }
        } catch {
            // Ignore corrupt draft storage.
        }
    }, [showNotice, syncPinnedOverlays]);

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
            .map(({ uid: _uid, screenshot_data_url, ...rest }) => ({
                ...rest,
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
            // Retry without target crop data URLs if storage quota is tight.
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

    return (
        <div data-qa-reporter-ignore="true" className="font-sans">
            <style>{`.qa-slim-scroll{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.2) transparent}.qa-slim-scroll::-webkit-scrollbar{width:4px;height:4px}.qa-slim-scroll::-webkit-scrollbar-track{background:transparent}.qa-slim-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.2);border-radius:9999px}.qa-slim-scroll::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,0.35)}`}</style>
            {toastBanner && (
                <div className="fixed bottom-20 right-4 z-[2147483640] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 shadow-2xl">
                    {toastBanner}
                </div>
            )}

            {/* Sharp Minimal 1px Element Highlighter + Pure Black Tag */}
            <div
                ref={overlayBoxRef}
                data-qa-reporter-ignore="true"
                style={{
                    opacity: 0,
                    left: 0,
                    top: 0,
                    zIndex: 2147483644,
                    border: '1px solid #3b82f6',
                    borderRadius: 0,
                    backgroundColor: 'rgba(59, 130, 246, 0.04)',
                }}
                className="pointer-events-none fixed will-change-transform"
            />
            <div
                ref={overlayBadgeRef}
                data-qa-reporter-ignore="true"
                style={{
                    opacity: 0,
                    left: 0,
                    top: 0,
                    zIndex: 2147483646,
                    borderRadius: 0,
                }}
                className="pointer-events-none fixed flex max-w-[380px] items-center gap-1.5 border border-white/15 bg-black/95 px-2 py-0.5 font-mono text-[10px] text-white will-change-transform"
            >
                <span ref={badgeCompRef} className="shrink-0 font-semibold text-white" />
                <span ref={badgeSelRef} className="truncate text-zinc-400" />
                <span ref={badgeDimRef} className="shrink-0 text-zinc-500" />
            </div>

            {/* Pinned Multi-Targets (scroll-synced 1px overlays with styled multi-line comment card) */}
            {isPicking &&
                pickedTargets.map((item, idx) => {
                    const keyId = item.uid || `${item.selector}-${idx}`;
                    const liveEl = item.uid ? pickedDomElementsRef.current.get(item.uid) : null;
                    const rect = liveEl && document.contains(liveEl) ? liveEl.getBoundingClientRect() : null;
                    const boxLeft = rect ? Math.round(rect.left) : Math.max(0, item.bounds.x);
                    const boxTop = rect ? Math.round(rect.top) : Math.max(0, item.bounds.y);
                    const boxWidth = rect ? Math.max(8, Math.round(rect.width)) : Math.max(8, item.bounds.width);
                    const boxHeight = rect ? Math.max(8, Math.round(rect.height)) : Math.max(8, item.bounds.height);
                    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1200;
                    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
                    const showPopoverAbove = boxTop + boxHeight + 170 > viewportH;
                    const alignPopoverRight = boxLeft + 324 > viewportW;
                    const isEditing = editingTargetIdx === idx;
                    return (
                        <div
                            key={keyId}
                            ref={(el) => {
                                if (el) {
                                    pinnedBoxDomRefs.current.set(keyId, el);
                                } else {
                                    pinnedBoxDomRefs.current.delete(keyId);
                                }
                            }}
                            data-qa-reporter-ignore="true"
                            style={{
                                left: 0,
                                top: 0,
                                transform: `translate3d(${boxLeft}px, ${boxTop}px, 0)`,
                                width: boxWidth,
                                height: boxHeight,
                                zIndex: isEditing ? 2147483645 : 2147483643,
                                border: '1px solid #10b981',
                                borderRadius: 0,
                                backgroundColor: 'rgba(16, 185, 129, 0.05)',
                            }}
                            className="pointer-events-none fixed will-change-transform"
                        >
                            <div
                                data-qa-reporter-ignore="true"
                                className={`pointer-events-auto absolute -top-5 flex max-w-[280px] items-center gap-1.5 border border-emerald-500/40 bg-black/95 px-2 py-0.5 font-mono text-[10px] text-white shadow ${
                                    alignPopoverRight ? 'right-0' : 'left-0'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowTargetsDrawer(false);
                                        setEditingTargetIdx(isEditing ? null : idx);
                                    }}
                                    title="Click to annotate this element"
                                    className="flex items-center gap-1.5 truncate cursor-pointer"
                                >
                                    <span className="font-bold text-emerald-400">#{idx + 1}</span>
                                    <span className="max-w-[160px] truncate font-sans text-zinc-200">
                                        {item.note ? item.note.split('\n')[0] : 'Add comment'}
                                    </span>
                                    {item.screenshot_data_url && (
                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" title="Crop captured" />
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (item.uid) {
                                            pickedDomElementsRef.current.delete(item.uid);
                                            pinnedBoxDomRefs.current.delete(item.uid);
                                            pinnedChildHistoryRef.current.delete(item.uid);
                                        }
                                        setPickedTargets((prev) => prev.filter((_, i) => i !== idx));
                                        setEditingTargetIdx((prev) => (prev === idx ? null : prev !== null && prev > idx ? prev - 1 : prev));
                                    }}
                                    title="Remove target"
                                    className="ml-0.5 text-zinc-400 hover:text-white cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            {isEditing && (
                                <div
                                    data-qa-reporter-ignore="true"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    className={`pointer-events-auto absolute w-80 rounded-xl border border-white/15 bg-black/95 p-3 text-white shadow-2xl backdrop-blur-md space-y-2.5 ${
                                        alignPopoverRight ? 'right-0' : 'left-0'
                                    } ${showPopoverAbove ? 'bottom-full mb-6' : 'top-full mt-1.5'}`}
                                >
                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                                                #{idx + 1}
                                            </span>
                                            <span className="truncate font-sans text-zinc-300">
                                                {formatFriendlyTargetLabel(item, idx)}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (item.uid) {
                                                        pickedDomElementsRef.current.delete(item.uid);
                                                        pinnedBoxDomRefs.current.delete(item.uid);
                                                        pinnedChildHistoryRef.current.delete(item.uid);
                                                    }
                                                    setPickedTargets((prev) => prev.filter((_, i) => i !== idx));
                                                    setEditingTargetIdx(null);
                                                }}
                                                title="Delete annotation"
                                                className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                                            >
                                                <Trash2 className="h-3 w-3" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEditingTargetIdx(null)}
                                                className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                                            >
                                                <X className="h-3 w-3" />
                                            </button>
                                        </div>
                                    </div>
                                    <textarea
                                        rows={3}
                                        autoFocus
                                        value={item.note || ''}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setPickedTargets((prev) =>
                                                prev.map((t, tIdx) => (tIdx === idx ? { ...t, note: val } : t)),
                                            );
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                setEditingTargetIdx(null);
                                            }
                                        }}
                                        placeholder={`Add multi-line comment on #${idx + 1}...`}
                                        className="qa-slim-scroll w-full resize-y rounded-lg border border-white/15 bg-zinc-900 px-2.5 py-2 text-xs leading-relaxed text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/70"
                                    />
                                    <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                                        <span>Enter save · Shift+Enter newline</span>
                                        <button
                                            type="button"
                                            onClick={() => setEditingTargetIdx(null)}
                                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                        >
                                            <Check className="h-3 w-3" />
                                            <span>Save</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}

            {/* Pure-Black Minimal Single-Row Dock + Multi-Comment Drawer */}
            {isPicking && (
                <div
                    data-qa-reporter-ignore="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    style={{ zIndex: 2147483647 }}
                    className="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2"
                >
                    {showTargetsDrawer && pickedTargets.length > 0 && (
                        <div className="w-[340px] max-w-[92vw] rounded-2xl border border-white/15 bg-black/95 p-3 text-xs text-white shadow-2xl backdrop-blur-md space-y-2">
                            <div className="flex items-center justify-between border-b border-white/10 pb-2">
                                <span className="font-semibold text-zinc-100">
                                    Pinned Annotations ({pickedTargets.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowTargetsDrawer(false)}
                                    className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </div>
                            <div className="qa-slim-scroll max-h-64 space-y-2 overflow-y-auto pr-1">
                                {pickedTargets.map((t, idx) => (
                                    <div
                                        key={t.uid || `${t.selector}-${idx}`}
                                        className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${
                                            editingTargetIdx === idx
                                                ? 'border-emerald-500/70 bg-zinc-900'
                                                : 'border-white/10 bg-zinc-950 hover:border-white/25'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const el = t.uid ? pickedDomElementsRef.current.get(t.uid) : null;
                                                    if (el && document.contains(el)) {
                                                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                                        window.setTimeout(syncPinnedOverlays, 260);
                                                    }
                                                    setEditingTargetIdx(idx);
                                                    setShowTargetsDrawer(false);
                                                }}
                                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                            >
                                                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                                                    #{idx + 1}
                                                </span>
                                                <span className="truncate font-sans text-[11px] text-zinc-200">
                                                    {formatFriendlyTargetLabel(t, idx)}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (t.uid) {
                                                        pickedDomElementsRef.current.delete(t.uid);
                                                        pinnedBoxDomRefs.current.delete(t.uid);
                                                        pinnedChildHistoryRef.current.delete(t.uid);
                                                    }
                                                    setPickedTargets((prev) => prev.filter((_, i) => i !== idx));
                                                    if (editingTargetIdx === idx) {
                                                        setEditingTargetIdx(null);
                                                    }
                                                }}
                                                className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                                                title="Delete annotation"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                        {t.screenshot_data_url && (
                                            <img
                                                src={t.screenshot_data_url}
                                                alt={`Pin #${idx + 1}`}
                                                className="max-h-16 max-w-full rounded border border-white/10 bg-zinc-900 object-contain"
                                            />
                                        )}
                                        <textarea
                                            rows={2}
                                            value={t.note || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setPickedTargets((prev) =>
                                                    prev.map((item, i) => (i === idx ? { ...item, note: val } : item)),
                                                );
                                            }}
                                            placeholder={`Comment on #${idx + 1}...`}
                                            className="qa-slim-scroll w-full resize-none rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-[11px] leading-snug text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-black/95 px-3 py-1.5 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
                        <Crosshair className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                        <span className="hidden sm:inline text-[11px] text-zinc-300">Pick &amp; annotate</span>
                        {activeTargetLabel && (
                            <span className="max-w-[140px] truncate rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                                {activeTargetLabel}
                            </span>
                        )}

                        <div className="mx-0.5 h-3.5 w-px bg-white/15" />

                        {pickedTargets.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setShowTargetsDrawer((prev) => !prev)}
                                    title="View & edit all pinned element comments"
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] cursor-pointer ${
                                        showTargetsDrawer
                                            ? 'bg-white text-black font-semibold'
                                            : 'bg-white/10 text-zinc-100 hover:bg-white/20'
                                    }`}
                                >
                                    <MessageSquare className="h-3 w-3" />
                                    <span>Pins ({pickedTargets.length})</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => openReportModal()}
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                >
                                    <Check className="h-3 w-3" />
                                    <span>Done</span>
                                </button>
                            </>
                        )}

                        <button
                            type="button"
                            onClick={stepTargetParent}
                            title="Expand selection to parent element (ArrowUp / [)"
                            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/20 cursor-pointer"
                        >
                            <ArrowUp className="h-3 w-3" />
                            <span className="hidden md:inline">Parent</span>
                        </button>
                        <button
                            type="button"
                            onClick={stepTargetChild}
                            title="Narrow back down to child element (ArrowDown / ])"
                            className="inline-flex items-center justify-center rounded-full bg-white/10 p-1 text-[11px] text-zinc-200 hover:bg-white/20 cursor-pointer"
                        >
                            <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsFrozen((prev) => {
                                    const next = !prev;
                                    frozenRef.current = next;
                                    return next;
                                });
                            }}
                            title="Freeze / Unfreeze hover target (F)"
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] cursor-pointer ${
                                isFrozen ? 'bg-amber-500 text-black font-semibold' : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                            }`}
                        >
                            {isFrozen ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                            <span className="hidden sm:inline">{isFrozen ? 'Frozen' : 'Freeze'}</span>
                        </button>
                        {isFrozen && currentHoverElementRef.current && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (currentHoverElementRef.current) {
                                        handleSelectHoveredTarget(currentHoverElementRef.current, false);
                                    }
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-zinc-200 cursor-pointer"
                            >
                                <Check className="h-3 w-3" />
                                <span>Pin</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setIsPicking(false);
                                setIsFrozen(false);
                                setShowTargetsDrawer(false);
                                hidePickerOverlay();
                            }}
                            title="Exit picker (Esc)"
                            className="rounded-full bg-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-rose-500/30 hover:text-white cursor-pointer"
                        >
                            Esc
                        </button>
                    </div>
                </div>
            )}

            {/* Floating Launcher Pill */}
            <div className="fixed bottom-4 right-4 z-[99990] flex flex-col items-end gap-2">
                {menuOpen && (
                    <div className="w-60 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141926] p-2 shadow-2xl text-xs text-slate-900 dark:text-slate-100">
                        <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                            <span>QA · {config.environment || 'staging'}</span>
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400">
                                DEV/QA
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => openReportModal()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                            <Camera className="h-3.5 w-3.5 text-rose-500" />
                            <span>Report Problem</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setMenuOpen(false);
                                setIsFrozen(false);
                                setIsPicking(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                            <Crosshair className="h-3.5 w-3.5 text-blue-500" />
                            <span>Pick Element / Component</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void startVideoClip()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                            <Video className="h-3.5 w-3.5 text-purple-500" />
                            <span>Record Screen Clip (45s)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void loadMyReports()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                            <ClipboardList className="h-3.5 w-3.5 text-amber-500" />
                            <span>My Submitted Reports</span>
                        </button>
                        <a
                            href={config.triageUrl || '/_qa'}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setMenuOpen(false)}
                            className="m-0 flex w-full items-center justify-between rounded-xl bg-transparent px-2.5 py-2 font-medium text-slate-700 dark:text-slate-200 no-underline hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            <span className="flex items-center gap-2">
                                <Shield className="h-3.5 w-3.5 text-emerald-500" />
                                <span>Open QA Board</span>
                            </span>
                            <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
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
                            setIsFrozen(false);
                            setIsPicking((prev) => !prev);
                        }}
                        title="Pick Element / React Component"
                        className="px-2.5 py-2 hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        <Crosshair className={`h-3.5 w-3.5 ${isPicking ? 'text-blue-400' : 'text-slate-300'}`} />
                    </button>
                    <div className="h-4 w-px bg-white/15" />
                    <button
                        type="button"
                        onClick={() => setMenuOpen((prev) => !prev)}
                        title="QA Menu"
                        className="px-2.5 py-2 text-[11px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                    >
                        ···
                    </button>
                </div>
            </div>

            {/* Report Modal (Opens Instantly!) */}
            {isOpen && (
                <div className="fixed inset-0 z-[99998] flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm">
                    <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141926] text-slate-900 dark:text-slate-100 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/10 text-rose-500">
                                    <Bug className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold leading-tight">
                                        Report a Problem ({config.environment || 'staging'})
                                    </h2>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {config.reporter
                                            ? `Submitting as ${config.reporter.name || config.reporter.email} (${config.reporter.role || config.reporter.guard})`
                                            : 'Editor file paths, API logs & device metadata are attached automatically'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {submittedReceipt ? (
                            <div className="space-y-4 overflow-y-auto p-5">
                                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                                            Saved as {submittedReceipt.reference}
                                        </span>
                                        <a
                                            href={`${config.triageUrl || '/_qa'}?issue=${submittedReceipt.id}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="m-0 inline-flex items-center gap-1 bg-transparent p-0 text-xs font-semibold text-emerald-700 dark:text-emerald-300 underline"
                                        >
                                            <span>Open in QA Board</span>
                                            <ExternalLink className="h-3 w-3" />
                                        </a>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                                        Copy this Markdown packet straight to an agent, or manage it from the QA Board / CLI / MCP.
                                    </p>
                                </div>

                                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3.5">
                                    <div className="mb-2 flex items-center justify-between">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                            Agent-Ready Markdown Packet
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void navigator.clipboard?.writeText(submittedReceipt.prompt);
                                                setCopiedPrompt(true);
                                                window.setTimeout(() => setCopiedPrompt(false), 2000);
                                            }}
                                            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                        >
                                            {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                            <span>{copiedPrompt ? 'Copied!' : 'Copy Prompt'}</span>
                                        </button>
                                    </div>
                                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                        {submittedReceipt.prompt}
                                    </pre>
                                </div>

                                <div className="flex justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setSubmittedReceipt(null)}
                                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                        Report Another
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-xl bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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

                                {(failedCount > 0 || backgroundCount > 0) && (
                                    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                                {failedCount > 0
                                                    ? `${failedCount} Error(s) captured on this page`
                                                    : 'No blocking errors'}
                                                {backgroundCount > 0 ? ` · ${backgroundCount} background fail(s)` : ''}
                                            </span>
                                            <div className="flex items-center gap-1.5">
                                                {backgroundCount > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowBackgroundErrors((p) => !p)}
                                                        className="rounded-lg border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
                                                    >
                                                        {showBackgroundErrors ? 'Hide Background' : 'Show Background'}
                                                    </button>
                                                )}
                                                {!title.trim() && (
                                                    <button
                                                        type="button"
                                                        onClick={prefillFromFailure}
                                                        className="rounded-lg bg-amber-500 px-2.5 py-0.5 text-[10px] font-semibold text-slate-950 hover:opacity-90 cursor-pointer"
                                                    >
                                                        Auto-fill
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap gap-1.5">
                                            {allErrorChips
                                                .filter((chip) => showBackgroundErrors || !chip.isBackground)
                                                .map((chip) => {
                                                    const checked = selectedErrorItems.includes(chip.baseKey);
                                                    return (
                                                        <button
                                                            key={chip.baseKey}
                                                            type="button"
                                                            onClick={() => toggleErrorSelection(chip.baseKey)}
                                                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] cursor-pointer ${
                                                                checked
                                                                    ? 'border-rose-500 bg-rose-500 text-white font-semibold'
                                                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                                            }`}
                                                        >
                                                            <span>{checked ? '✓' : '+'}</span>
                                                            <span className="max-w-[260px] truncate">{chip.label}</span>
                                                        </button>
                                                    );
                                                })}
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="space-y-1.5 sm:col-span-2">
                                        <label className="font-semibold">Issue Summary *</label>
                                        <input
                                            type="text"
                                            required
                                            autoFocus
                                            value={title}
                                            onChange={(e) => setTitle(e.target.value)}
                                            placeholder="e.g. Export button fails & header card wraps on mobile"
                                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/30"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <label className="font-semibold">Severity</label>
                                        <select
                                            value={severity}
                                            onChange={(e) => setSeverity(e.target.value as typeof severity)}
                                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                                        >
                                            <option value="critical">Critical (Blocker)</option>
                                            <option value="high">High (Broken flow)</option>
                                            <option value="medium">Medium</option>
                                            <option value="low">Low (Polish)</option>
                                        </select>
                                    </div>
                                </div>

                                {!config.reporter && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1.5">
                                            <label className="font-semibold">Your Name (optional)</label>
                                            <input
                                                type="text"
                                                value={guestName}
                                                onChange={(e) => setGuestName(e.target.value)}
                                                placeholder="Client / QA Name"
                                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="font-semibold">Your Email (optional)</label>
                                            <input
                                                type="email"
                                                value={guestEmail}
                                                onChange={(e) => setGuestEmail(e.target.value)}
                                                placeholder="tester@company.com"
                                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <label className="font-semibold">Steps / Expected vs Actual</label>
                                    <textarea
                                        rows={3}
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        placeholder="What did you click, what happened, and what should happen instead?"
                                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/30"
                                    />
                                </div>

                                {/* Auto-Attached Code Files + Multi-Target Selector */}
                                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3.5 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1.5 font-semibold">
                                            <FileCode2 className="h-3.5 w-3.5 text-blue-500" />
                                            <span>Selected Annotations ({pickedTargets.length})</span>
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsOpen(false);
                                                    setIsFrozen(false);
                                                    setIsPicking(true);
                                                }}
                                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-semibold hover:bg-slate-100 cursor-pointer"
                                            >
                                                <Crosshair className="h-3 w-3 text-blue-500" />
                                                <span>{pickedTargets.length > 0 ? '+ Add More Targets' : 'Pick Target(s)'}</span>
                                            </button>
                                            {pickedTargets.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setPickedTargets([]);
                                                        pickedDomElementsRef.current.clear();
                                                        pinnedBoxDomRefs.current.clear();
                                                        pinnedChildHistoryRef.current.clear();
                                                    }}
                                                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                                    title="Clear all targets"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {guessedFile && (
                                        <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-2.5 py-1.5 font-mono text-[11px] text-blue-700 dark:text-blue-300">
                                            Page: {guessedFile}
                                        </div>
                                    )}
                                    {pickedTargets.length > 0 && (
                                        <div className="space-y-2">
                                            {pickedTargets.map((item, idx) => (
                                                <div
                                                    key={item.uid || `${item.selector}-${idx}`}
                                                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="font-semibold text-[11px] text-emerald-600 dark:text-emerald-400 truncate">
                                                            #{idx + 1} · {formatFriendlyTargetLabel(item, idx)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (item.uid) {
                                                                    pickedDomElementsRef.current.delete(item.uid);
                                                                    pinnedBoxDomRefs.current.delete(item.uid);
                                                                }
                                                                setPickedTargets((prev) => prev.filter((_, i) => i !== idx));
                                                            }}
                                                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                                        >
                                                            <X className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                    {item.screenshot_data_url && (
                                                        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-1">
                                                            <img
                                                                src={item.screenshot_data_url}
                                                                alt={`Component #${idx + 1}`}
                                                                className="max-h-28 w-auto object-contain"
                                                            />
                                                        </div>
                                                    )}
                                                    <textarea
                                                        rows={2}
                                                        value={item.note || ''}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setPickedTargets((prev) =>
                                                                prev.map((t, i) => (i === idx ? { ...t, note: val } : t)),
                                                            );
                                                        }}
                                                        placeholder={`Optional multi-line comment for target #${idx + 1}...`}
                                                        className="qa-slim-scroll w-full resize-y rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-[11px] leading-relaxed"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Optional Full-Viewport Screenshot / Clip (Skipped automatically when components are cropped) */}
                                {(pickedTargets.length === 0 || screenshotUrl || capturingShot) ? (
                                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3.5 space-y-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="font-semibold">
                                                {pickedTargets.length > 0 ? 'Optional Full Page Screenshot' : 'Screenshot (or Ctrl+V paste)'}
                                            </span>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {screenshotUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setStudioDraftUrl(screenshotUrl);
                                                            setAnnotationHistory([]);
                                                            setPendingTextAnchor(null);
                                                            setStudioOpen(true);
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-blue-500/40 bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-500 cursor-pointer"
                                                    >
                                                        <Pencil className="h-3 w-3" />
                                                        <span>Annotate Studio</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => void handleCaptureTabScreen()}
                                                    title="Capture pixel-perfect live browser tab frame (works for video/canvas/iframes)"
                                                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-semibold hover:bg-slate-100 cursor-pointer"
                                                >
                                                    <MonitorPlay className="h-3 w-3 text-emerald-500" />
                                                    <span>Capture Tab</span>
                                                </button>
                                                <label className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-semibold hover:bg-slate-100 cursor-pointer">
                                                    <Upload className="h-3 w-3" />
                                                    <span>Upload</span>
                                                    <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
                                                </label>
                                                {screenshotUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setScreenshotUrl(null);
                                                            setStudioDraftUrl(null);
                                                        }}
                                                        className="text-slate-400 hover:text-rose-500 cursor-pointer p-1"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {capturingShot && (
                                            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2.5 text-[11px] text-slate-500">
                                                <span className="inline-flex items-center gap-2">
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                                                    <span>Capturing page preview in background...</span>
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        captureGenRef.current++;
                                                        setCapturingShot(false);
                                                    }}
                                                    className="text-rose-500 font-semibold hover:underline cursor-pointer"
                                                >
                                                    Skip
                                                </button>
                                            </div>
                                        )}

                                        {shotTimeoutNote && !screenshotUrl && !capturingShot && (
                                            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                                                {shotTimeoutNote}
                                            </div>
                                        )}

                                        {screenshotUrl && (
                                            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-black/5">
                                                <img
                                                    src={screenshotUrl}
                                                    alt="Captured QA viewport"
                                                    className="h-auto max-h-48 w-full object-contain"
                                                />
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                                        <span>Component crops attached directly — full-page capture skipped.</span>
                                        <button
                                            type="button"
                                            onClick={triggerBackgroundScreenshot}
                                            className="font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                                        >
                                            + Capture Full Page
                                        </button>
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1">
                                        Page: <strong className="text-slate-900 dark:text-slate-200">{currentComponent || 'Page'}</strong>
                                    </span>
                                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1">
                                        Steps: <strong className="text-slate-900 dark:text-slate-200">{getCapturedBreadcrumbs().length}</strong>
                                    </span>
                                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1">
                                        API calls: <strong className="text-slate-900 dark:text-slate-200">{recentNetwork.length}</strong>
                                        {failedCount > 0 && <span className="text-rose-500"> ({failedCount} failed)</span>}
                                    </span>
                                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1">
                                        Console errors:{' '}
                                        <strong className={recentErrors.length > 0 ? 'text-rose-500' : 'text-slate-900 dark:text-slate-200'}>
                                            {recentErrors.length}
                                        </strong>
                                    </span>
                                    {videoDataUrl && (
                                        <span className="inline-flex items-center gap-1 rounded-lg bg-purple-500/15 px-2 py-1 text-purple-600 dark:text-purple-300 font-semibold">
                                            <Video className="h-3 w-3" />
                                            <span>Screen clip ready</span>
                                            <button
                                                type="button"
                                                onClick={() => setVideoDataUrl(null)}
                                                className="ml-1 text-rose-500 hover:underline cursor-pointer"
                                            >
                                                ×
                                            </button>
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 px-4 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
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

            {/* Roomy Fullscreen Screenshot Studio Annotator */}
            {studioOpen && studioDraftUrl && (
                <div className="fixed inset-0 z-[2147483645] flex flex-col bg-slate-950/95 text-white backdrop-blur">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {(
                                [
                                    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
                                    { id: 'rect', label: 'Box', icon: Square },
                                    { id: 'text', label: 'Text Callout', icon: Type },
                                    { id: 'redact', label: 'Blur / Hide', icon: EyeOff },
                                    { id: 'pen', label: 'Pen', icon: Pencil },
                                ] as const
                            ).map((tool) => {
                                const Icon = tool.icon;
                                return (
                                    <button
                                        key={tool.id}
                                        type="button"
                                        onClick={() => {
                                            setPendingTextAnchor(null);
                                            setAnnotationTool(tool.id);
                                        }}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                            annotationTool === tool.id
                                                ? 'bg-blue-600 text-white shadow'
                                                : 'bg-white/10 text-slate-200 hover:bg-white/20'
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        <span>{tool.label}</span>
                                    </button>
                                );
                            })}

                            <div className="mx-2 flex items-center gap-1.5 border-l border-white/15 pl-3">
                                {(['#ef4444', '#f59e0b', '#2563eb', '#10b981'] as const).map((color) => (
                                    <button
                                        key={color}
                                        type="button"
                                        onClick={() => setAnnotationColor(color)}
                                        style={{ backgroundColor: color }}
                                        className={`h-5 w-5 rounded-full cursor-pointer ${
                                            annotationColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-950' : 'opacity-75'
                                        }`}
                                    />
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            {annotationHistory.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleUndoStudio}
                                    className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 cursor-pointer"
                                >
                                    <Undo2 className="h-3.5 w-3.5" />
                                    <span>Undo</span>
                                </button>
                            )}
                            {rawScreenshotUrl && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStudioDraftUrl(rawScreenshotUrl);
                                        setAnnotationHistory([]);
                                        setPendingTextAnchor(null);
                                        drawImageToCanvas(rawScreenshotUrl);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 cursor-pointer"
                                >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Reset</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setStudioOpen(false)}
                                className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    if (studioDraftUrl) {
                                        setScreenshotUrl(studioDraftUrl);
                                    }
                                    setStudioOpen(false);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                            >
                                <Check className="h-3.5 w-3.5" />
                                <span>Apply Annotation</span>
                            </button>
                        </div>
                    </div>

                    <div className="relative flex flex-1 items-center justify-center overflow-auto p-4 sm:p-6">
                        <div className="relative inline-block max-h-full max-w-full">
                            <canvas
                                ref={canvasRef}
                                onMouseDown={startDraw}
                                onMouseMove={moveDraw}
                                onMouseUp={endDraw}
                                onMouseLeave={endDraw}
                                className="max-h-[82vh] max-w-[94vw] cursor-crosshair rounded-xl border border-white/15 shadow-2xl"
                            />

                            {pendingTextAnchor && (
                                <div
                                    style={{
                                        left: `${Math.min(Math.max(pendingTextAnchor.xPct, 5), 78)}%`,
                                        top: `${Math.min(Math.max(pendingTextAnchor.yPct, 5), 88)}%`,
                                    }}
                                    className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-900 p-1.5 shadow-2xl"
                                >
                                    <input
                                        type="text"
                                        autoFocus
                                        value={calloutText}
                                        onChange={(e) => setCalloutText(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                stampCalloutText();
                                            } else if (e.key === 'Escape') {
                                                e.preventDefault();
                                                setPendingTextAnchor(null);
                                            }
                                        }}
                                        placeholder="Type callout label..."
                                        className="w-44 rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-white outline-none"
                                    />
                                    <button
                                        type="button"
                                        onClick={stampCalloutText}
                                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                    >
                                        Stamp
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* 1-Click Crash Report Toast */}
            {crashBanner && !isOpen && (
                <div className="fixed bottom-16 right-4 z-[99995] flex max-w-sm items-center gap-2.5 rounded-2xl border border-rose-500/40 bg-slate-950 p-3 text-xs text-white shadow-2xl">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                    <div className="min-w-0 flex-1">
                        <div className="font-bold text-rose-300">
                            {crashBanner.kind === 'api_500' ? 'Server Error Detected' : 'Runtime Exception Detected'}
                        </div>
                        <div className="truncate text-[11px] text-slate-300">{crashBanner.summary}</div>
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
                        className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {/* Active Screen Recording Floating Bar */}
            {isRecordingClip && (
                <div className="fixed top-4 left-1/2 z-[2147483647] -translate-x-1/2 flex items-center gap-3 rounded-full border border-rose-500/40 bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-2xl">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-ping" />
                    <span>Recording Clip ({recordSeconds}s / 45s)</span>
                    <button
                        type="button"
                        onClick={() => void stopVideoClip()}
                        className="rounded-full bg-rose-600 px-3 py-1 text-[11px] hover:bg-rose-500 cursor-pointer"
                    >
                        Stop & Attach
                    </button>
                </div>
            )}

            {/* Tester / Client My Submitted Reports Drawer */}
            {myReportsOpen && (
                <div className="fixed inset-0 z-[99998] flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm">
                    <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141926] text-slate-900 dark:text-slate-100 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                            <div className="flex items-center gap-2">
                                <ClipboardList className="h-4 w-4 text-amber-500" />
                                <h3 className="text-sm font-bold">My Submitted QA Reports</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setMyReportsOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
                            {loadingMyReports ? (
                                <div className="flex items-center justify-center py-10 text-slate-500 gap-2">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    <span>Loading your reports...</span>
                                </div>
                            ) : myReports.length === 0 ? (
                                <div className="py-10 text-center text-slate-500">
                                    You haven&apos;t submitted any reports in this session yet.
                                </div>
                            ) : (
                                myReports.map((item) => (
                                    <div
                                        key={item.id}
                                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                                                {item.reference}
                                            </span>
                                            <span className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase">
                                                {item.status.replace('_', ' ')}
                                            </span>
                                        </div>
                                        <div className="font-semibold text-sm">{item.title}</div>
                                        {item.resolution_notes && (
                                            <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                                                Dev note ({item.resolved_by || 'Team'}): {item.resolution_notes}
                                            </div>
                                        )}
                                        <div className="flex items-center gap-2 pt-1">
                                            {item.status === 'resolved' && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleMyReportAction(item.id, 'verify')}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                                    >
                                                        <CheckCircle2 className="h-3 w-3" />
                                                        <span>Verify Fix ✓</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleMyReportAction(item.id, 'reopen')}
                                                        className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                                    >
                                                        Still Broken (Re-open)
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
