import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
    ArrowDown,
    ArrowUp,
    ArrowUpRight,
    Bug,
    Camera,
    Check,
    Copy,
    Crosshair,
    ExternalLink,
    Lock,
    Pencil,
    RotateCcw,
    Send,
    Shield,
    Square,
    Trash2,
    Undo2,
    Unlock,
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
    normalizeHoverTarget,
    peekElementHoverMeta,
    type PickedElementContext,
} from './element-inspector';
import { captureViewportPng, readImageFileAsDataUrl } from './screenshot';

interface HostProps {
    config: QaReporterConfig;
    currentComponent?: string;
    currentRouteName?: string | null;
    pageProps?: Record<string, unknown>;
}

type AnnotationTool = 'pen' | 'rect' | 'arrow';
type AnnotationColor = '#ef4444' | '#f59e0b' | '#2563eb';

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
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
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

function drawCanvasArrow(
    ctx: CanvasRenderingContext2D,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    lineWidth: number,
): void {
    const headLength = Math.max(14, lineWidth * 4);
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
    const [category, setCategory] = useState<'bug' | 'ui' | 'api' | 'performance' | 'copy' | 'security' | 'other'>('bug');
    const [guestName, setGuestName] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().name : ''));
    const [guestEmail, setGuestEmail] = useState(() => (typeof window !== 'undefined' ? getStoredGuestIdentity().email : ''));
    const [pickedElement, setPickedElement] = useState<PickedElementContext | null>(null);
    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    const [rawScreenshotUrl, setRawScreenshotUrl] = useState<string | null>(null);
    const [annotating, setAnnotating] = useState(false);
    const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('arrow');
    const [annotationColor, setAnnotationColor] = useState<AnnotationColor>('#ef4444');
    const [annotationHistory, setAnnotationHistory] = useState<string[]>([]);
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

    // 60fps imperative refs for picker highlight (zero React re-renders during mousemove)
    const overlayBoxRef = useRef<HTMLDivElement | null>(null);
    const overlayBadgeRef = useRef<HTMLDivElement | null>(null);
    const badgeCompRef = useRef<HTMLSpanElement | null>(null);
    const badgeSelRef = useRef<HTMLSpanElement | null>(null);
    const badgeDimRef = useRef<HTMLSpanElement | null>(null);
    const currentHoverElementRef = useRef<Element | null>(null);
    const childHistoryRef = useRef<Element[]>([]);
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
    const frozenRef = useRef(false);
    const rafIdRef = useRef<number | null>(null);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);
    const drawOriginRef = useRef<{ x: number; y: number } | null>(null);
    const drawSnapshotRef = useRef<ImageData | null>(null);

    useEffect(() => {
        frozenRef.current = isFrozen;
    }, [isFrozen]);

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

    /**
     * Paints the bounding highlight box + smart floating badge directly on the GPU layer.
     * Places the badge cleanly above/below small elements so text & icons are never obscured.
     */
    const paintTargetOverlay = useCallback((element: Element | null) => {
        const boxEl = overlayBoxRef.current;
        const badgeEl = overlayBadgeRef.current;
        if (!boxEl || !badgeEl) {
            return;
        }

        if (!element || !document.contains(element) || element.closest('[data-qa-reporter-ignore="true"]')) {
            boxEl.style.opacity = '0';
            badgeEl.style.opacity = '0';
            currentHoverElementRef.current = null;
            return;
        }

        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) {
            boxEl.style.opacity = '0';
            badgeEl.style.opacity = '0';
            return;
        }

        const meta = peekElementHoverMeta(element);
        const pad = rect.width < 28 || rect.height < 28 ? 3 : 0;
        const left = Math.max(0, rect.left - pad);
        const top = Math.max(0, rect.top - pad);
        const width = Math.max(8, rect.width + pad * 2);
        const height = Math.max(8, rect.height + pad * 2);

        boxEl.style.opacity = '1';
        boxEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        boxEl.style.width = `${Math.round(width)}px`;
        boxEl.style.height = `${Math.round(height)}px`;

        if (badgeCompRef.current) {
            badgeCompRef.current.textContent = meta.componentName ? `<${meta.componentName}>` : `<${meta.tag}>`;
        }
        if (badgeSelRef.current) {
            badgeSelRef.current.textContent = meta.shortSelector;
        }
        if (badgeDimRef.current) {
            badgeDimRef.current.textContent = `${Math.round(rect.width)}×${Math.round(rect.height)}`;
        }

        const badgeHeight = badgeEl.offsetHeight || 28;
        const badgeWidth = Math.min(badgeEl.offsetWidth || 300, window.innerWidth - 20);
        const gap = 10;

        let badgeTop = top - badgeHeight - gap;
        if (badgeTop < 12) {
            const belowTop = top + height + gap;
            badgeTop = belowTop + badgeHeight <= window.innerHeight - 64 ? belowTop : 12;
        }

        const badgeLeft = Math.max(10, Math.min(left, window.innerWidth - badgeWidth - 10));

        badgeEl.style.opacity = '1';
        badgeEl.style.transform = `translate3d(${Math.round(badgeLeft)}px, ${Math.round(badgeTop)}px, 0)`;

        currentHoverElementRef.current = element;
        if (frozenRef.current) {
            setActiveTargetLabel(`${meta.componentName ? `<${meta.componentName}> ` : ''}${meta.shortSelector}`);
        }
    }, []);

    const stepTargetParent = useCallback(() => {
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
    }, [paintTargetOverlay]);

    const stepTargetChild = useCallback(() => {
        const prev = childHistoryRef.current.pop();
        if (prev && document.contains(prev)) {
            paintTargetOverlay(prev);
        }
    }, [paintTargetOverlay]);

    const openReportModal = useCallback(
        async (elementOverride?: PickedElementContext | null) => {
            setMenuOpen(false);
            setIsPicking(false);
            setIsFrozen(false);
            hidePickerOverlay();
            setSubmittedReceipt(null);
            setErrorMsg(null);
            setAnnotating(false);
            setAnnotationHistory([]);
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
        },
        [hidePickerOverlay],
    );

    const handleSelectHoveredTarget = useCallback(
        (target: Element, copyOnly: boolean) => {
            const info = inspectDomElement(target);
            setIsPicking(false);
            setIsFrozen(false);
            hidePickerOverlay();

            if (copyOnly) {
                const snippet = formatReactGrabSnippet(info);
                void navigator.clipboard?.writeText(snippet);
                showNotice('Copied React/DOM target context to clipboard.');
                return;
            }

            void openReportModal(info);
        },
        [hidePickerOverlay, openReportModal, showNotice],
    );

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'q') {
                event.preventDefault();
                void openReportModal();
                return;
            }

            if (!isPicking) {
                if (event.key === 'Escape' && (isOpen || menuOpen)) {
                    event.preventDefault();
                    setMenuOpen(false);
                    setIsOpen(false);
                }
                return;
            }

            if (event.key === 'Escape') {
                event.preventDefault();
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
    }, [handleSelectHoveredTarget, hidePickerOverlay, isOpen, isPicking, menuOpen, openReportModal, stepTargetChild, stepTargetParent]);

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
                            setAnnotationHistory([]);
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
                if (!rawEl || rawEl.closest('[data-qa-reporter-ignore="true"]')) {
                    paintTargetOverlay(null);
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
            const rawTarget = document.elementFromPoint(event.clientX, event.clientY);
            if (rawTarget && rawTarget.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            const chosen =
                currentHoverElementRef.current ||
                (rawTarget ? normalizeHoverTarget(rawTarget) : null);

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

        return () => {
            if (rafIdRef.current !== null) {
                window.cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            document.removeEventListener('pointermove', handlePointerMove, true);
            document.removeEventListener('click', handleClick, true);
            window.removeEventListener('scroll', handleScrollOrResize, true);
            window.removeEventListener('resize', handleScrollOrResize);
            window.removeEventListener('wheel', handleWheel, true);
        };
    }, [handleSelectHoveredTarget, hidePickerOverlay, isPicking, paintTargetOverlay, stepTargetChild, stepTargetParent]);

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
        if (!annotating || !screenshotUrl) {
            return;
        }
        drawImageToCanvas(screenshotUrl);
    }, [annotating, drawImageToCanvas, screenshotUrl]);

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
        if (screenshotUrl) {
            setAnnotationHistory((prev) => [...prev.slice(-14), screenshotUrl]);
        }
        isDrawingRef.current = true;
        const pt = canvasCoords(event);
        drawOriginRef.current = pt;
        drawSnapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);

        ctx.strokeStyle = annotationColor;
        ctx.fillStyle = `${annotationColor}22`;
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 300));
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
            const w = Math.abs(pt.x - origin.x);
            const h = Math.abs(pt.y - origin.y);
            ctx.fillRect(x, y, w, h);
            ctx.strokeRect(x, y, w, h);
        } else if (annotationTool === 'arrow') {
            drawCanvasArrow(ctx, origin.x, origin.y, pt.x, pt.y, ctx.lineWidth);
        }
    };

    const endDraw = () => {
        if (!isDrawingRef.current || !canvasRef.current) {
            return;
        }
        isDrawingRef.current = false;
        drawOriginRef.current = null;
        drawSnapshotRef.current = null;
        try {
            setScreenshotUrl(canvasRef.current.toDataURL('image/png'));
        } catch {
            // Keep existing screenshot if canvas export fails.
        }
    };

    const handleUndoAnnotation = () => {
        setAnnotationHistory((prev) => {
            if (prev.length === 0) {
                return prev;
            }
            const next = [...prev];
            const restored = next.pop()!;
            setScreenshotUrl(restored);
            if (annotating) {
                drawImageToCanvas(restored);
            }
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
            setScreenshotUrl(dataUrl);
            setRawScreenshotUrl(dataUrl);
            setAnnotationHistory([]);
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
            setAnnotationHistory([]);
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
    const failedCalls = recentNetwork.filter((c) => !c.ok || (c.status ?? 0) >= 400);
    const failedCount = failedCalls.length;

    const prefillFromFailure = () => {
        const lastFailed = failedCalls[failedCalls.length - 1];
        const lastErr = recentErrors[recentErrors.length - 1];
        if (lastFailed) {
            setCategory('api');
            setSeverity((lastFailed.status ?? 0) >= 500 ? 'critical' : 'high');
            setTitle(`${lastFailed.method} ${lastFailed.url} returned HTTP ${lastFailed.status ?? 'ERR'}`);
            if (lastFailed.error_excerpt) {
                setDescription(`API failure captured automatically:\n${lastFailed.error_excerpt}`);
            }
        } else if (lastErr) {
            setCategory('bug');
            setSeverity('high');
            setTitle(`Console error on ${currentComponent || window.location.pathname}`);
            setDescription(lastErr.message);
        }
    };

    return (
        <div data-qa-reporter-ignore="true" className="font-sans">
            {toastBanner && (
                <div className="fixed bottom-20 right-4 z-[2147483640] rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-2xl">
                    {toastBanner}
                </div>
            )}

            {/* High-FPS Imperative Element Highlighter (Never obscures text or small buttons) */}
            <div
                ref={overlayBoxRef}
                data-qa-reporter-ignore="true"
                style={{
                    opacity: 0,
                    left: 0,
                    top: 0,
                    zIndex: 2147483644,
                    boxShadow: '0 0 0 2px #2563eb, 0 0 0 5px rgba(37, 99, 235, 0.16)',
                }}
                className="pointer-events-none fixed rounded-md bg-blue-500/10 will-change-transform"
            />
            <div
                ref={overlayBadgeRef}
                data-qa-reporter-ignore="true"
                style={{
                    opacity: 0,
                    left: 0,
                    top: 0,
                    zIndex: 2147483646,
                }}
                className="pointer-events-none fixed flex max-w-[440px] items-center gap-1.5 rounded-lg border border-blue-400/50 bg-slate-950/95 px-2.5 py-1 font-mono text-[11px] text-white shadow-2xl will-change-transform"
            >
                <span ref={badgeCompRef} className="shrink-0 font-bold text-blue-300" />
                <span ref={badgeSelRef} className="truncate text-slate-300" />
                <span ref={badgeDimRef} className="shrink-0 rounded bg-white/10 px-1.5 py-0.2 text-[10px] text-slate-300" />
            </div>

            {/* Interactive Picker Control Dock */}
            {isPicking && (
                <div
                    data-qa-reporter-ignore="true"
                    style={{ zIndex: 2147483647 }}
                    className="fixed bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center gap-2 rounded-2xl border border-blue-500/40 bg-slate-950/95 px-3.5 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur"
                >
                    <Crosshair className="h-4 w-4 shrink-0 text-blue-400 animate-pulse" />
                    <span className="hidden md:inline text-slate-200">
                        Click target · <kbd className="rounded bg-white/10 px-1 py-0.5 text-[10px]">↑/↓</kbd> parent ·{' '}
                        <kbd className="rounded bg-white/10 px-1 py-0.5 text-[10px]">F</kbd> freeze ·{' '}
                        <kbd className="rounded bg-white/10 px-1 py-0.5 text-[10px]">Shift+Click</kbd> copy
                    </span>
                    {activeTargetLabel && (
                        <span className="max-w-[180px] truncate rounded-md bg-blue-500/20 px-2 py-0.5 font-mono text-[10px] text-blue-200">
                            {activeTargetLabel}
                        </span>
                    )}
                    <div className="flex items-center gap-1 border-l border-white/15 pl-2">
                        <button
                            type="button"
                            onClick={stepTargetParent}
                            title="Expand to parent component (ArrowUp / [)"
                            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20 cursor-pointer"
                        >
                            <ArrowUp className="h-3 w-3" />
                            <span>Parent</span>
                        </button>
                        <button
                            type="button"
                            onClick={stepTargetChild}
                            title="Step back down to child (ArrowDown / ])"
                            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20 cursor-pointer"
                        >
                            <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                setIsFrozen((prev) => {
                                    const next = !prev;
                                    frozenRef.current = next;
                                    return next;
                                })
                            }
                            title="Freeze / Unfreeze target (F)"
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] cursor-pointer ${
                                isFrozen ? 'bg-amber-500 text-slate-950 font-semibold' : 'bg-white/10 hover:bg-white/20'
                            }`}
                        >
                            {isFrozen ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                            <span>{isFrozen ? 'Frozen' : 'Freeze'}</span>
                        </button>
                        {isFrozen && currentHoverElementRef.current && (
                            <button
                                type="button"
                                onClick={() => handleSelectHoveredTarget(currentHoverElementRef.current!, false)}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold hover:bg-blue-500 cursor-pointer"
                            >
                                <Check className="h-3 w-3" />
                                <span>Select</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setIsPicking(false);
                                setIsFrozen(false);
                                hidePickerOverlay();
                            }}
                            className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-500/35 cursor-pointer"
                        >
                            Esc
                        </button>
                    </div>
                </div>
            )}

            {/* Floating Launcher Pill */}
            <div className="fixed bottom-4 right-4 z-[99990] flex flex-col items-end gap-2">
                {menuOpen && (
                    <div className="w-60 rounded-2xl border border-border bg-card p-2 shadow-2xl text-xs text-foreground">
                        <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                            <span>QA · {config.environment || 'staging'}</span>
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400">
                                DEV/QA
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => void openReportModal()}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-muted cursor-pointer"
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
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium hover:bg-muted cursor-pointer"
                        >
                            <Crosshair className="h-3.5 w-3.5 text-blue-500" />
                            <span>Pick Element / Component</span>
                        </button>
                        <a
                            href={config.triageUrl || '/_qa'}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setMenuOpen(false)}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <span className="flex items-center gap-2">
                                <Shield className="h-3.5 w-3.5 text-emerald-500" />
                                <span>Open QA Board</span>
                            </span>
                            <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                    </div>
                )}

                <div className="flex items-center overflow-hidden rounded-full border border-border bg-foreground text-background shadow-xl">
                    <button
                        type="button"
                        onClick={() => void openReportModal()}
                        title="Report a Problem (Alt+Shift+Q)"
                        className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold hover:opacity-85 transition-opacity cursor-pointer"
                    >
                        <Bug className="h-3.5 w-3.5 text-rose-400" />
                        <span className="hidden sm:inline">Report Issue</span>
                        {(failedCount > 0 || recentErrors.length > 0) && (
                            <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                                {failedCount + recentErrors.length}
                            </span>
                        )}
                    </button>
                    <div className="h-4 w-px bg-background/20" />
                    <button
                        type="button"
                        onClick={() => {
                            setMenuOpen(false);
                            setIsFrozen(false);
                            setIsPicking((prev) => !prev);
                        }}
                        title="Pick Element / React Component"
                        className="px-2.5 py-2 hover:opacity-80 transition-opacity cursor-pointer"
                    >
                        <Crosshair className={`h-3.5 w-3.5 ${isPicking ? 'text-blue-400' : ''}`} />
                    </button>
                    <div className="h-4 w-px bg-background/20" />
                    <button
                        type="button"
                        onClick={() => setMenuOpen((prev) => !prev)}
                        title="QA Menu"
                        className="px-2.5 py-2 text-[11px] font-bold opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
                    >
                        ···
                    </button>
                </div>
            </div>

            {/* Report Modal */}
            {isOpen && (
                <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
                    <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
                        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/10 text-rose-500">
                                    <Bug className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold leading-tight">
                                        Report a Problem ({config.environment || 'staging'})
                                    </h2>
                                    <p className="text-[11px] text-muted-foreground">
                                        {config.reporter
                                            ? `Submitting as ${config.reporter.name || config.reporter.email} (${config.reporter.role || config.reporter.guard})`
                                            : 'Full telemetry, API logs & device metadata are attached automatically'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {submittedReceipt ? (
                            <div className="space-y-4 overflow-y-auto p-5">
                                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-300">
                                            Saved as {submittedReceipt.reference}
                                        </span>
                                        <a
                                            href={`${config.triageUrl || '/_qa'}?issue=${submittedReceipt.id}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-300 underline"
                                        >
                                            <span>Open in QA Board</span>
                                            <ExternalLink className="h-3 w-3" />
                                        </a>
                                    </div>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        Copy this Markdown packet straight to an agent, or manage it from the QA Board / CLI / MCP.
                                    </p>
                                </div>

                                <div className="rounded-2xl border border-border bg-muted/40 p-3.5">
                                    <div className="mb-2 flex items-center justify-between">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            Agent-Ready Markdown Packet
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void navigator.clipboard?.writeText(submittedReceipt.prompt);
                                                setCopiedPrompt(true);
                                                window.setTimeout(() => setCopiedPrompt(false), 2000);
                                            }}
                                            className="inline-flex items-center gap-1 rounded-xl bg-foreground px-3 py-1.5 text-[11px] font-semibold text-background cursor-pointer"
                                        >
                                            {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                            <span>{copiedPrompt ? 'Copied!' : 'Copy Prompt'}</span>
                                        </button>
                                    </div>
                                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                                        {submittedReceipt.prompt}
                                    </pre>
                                </div>

                                <div className="flex justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setSubmittedReceipt(null)}
                                        className="rounded-xl border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted cursor-pointer"
                                    >
                                        Report Another
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background cursor-pointer"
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

                                {(failedCount > 0 || recentErrors.length > 0) && !title.trim() && (
                                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                            Detected {failedCount} failed API call(s) & {recentErrors.length} console error(s) on this page.
                                        </span>
                                        <button
                                            type="button"
                                            onClick={prefillFromFailure}
                                            className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:opacity-90 cursor-pointer"
                                        >
                                            Auto-fill Details
                                        </button>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <label className="font-semibold text-foreground">Issue Summary *</label>
                                    <input
                                        type="text"
                                        required
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder="e.g. Export CSV button returns 500 on filtered dates"
                                        className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/30"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <label className="font-semibold text-foreground">Severity</label>
                                        <select
                                            value={severity}
                                            onChange={(e) => setSeverity(e.target.value as typeof severity)}
                                            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs"
                                        >
                                            <option value="critical">Critical (Blocker / 500)</option>
                                            <option value="high">High (Broken flow)</option>
                                            <option value="medium">Medium (UX / Minor bug)</option>
                                            <option value="low">Low (Copy / Cosmetic)</option>
                                        </select>
                                    </div>
                                    <div className="space-y-1.5">
                                        <label className="font-semibold text-foreground">Category</label>
                                        <select
                                            value={category}
                                            onChange={(e) => setCategory(e.target.value as typeof category)}
                                            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs"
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
                                            <label className="font-semibold text-foreground">Your Name (optional)</label>
                                            <input
                                                type="text"
                                                value={guestName}
                                                onChange={(e) => setGuestName(e.target.value)}
                                                placeholder="Client / QA Name"
                                                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="font-semibold text-foreground">Your Email (optional)</label>
                                            <input
                                                type="email"
                                                value={guestEmail}
                                                onChange={(e) => setGuestEmail(e.target.value)}
                                                placeholder="tester@company.com"
                                                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs"
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <label className="font-semibold text-foreground">Steps / Expected vs Actual</label>
                                    <textarea
                                        rows={3}
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        placeholder="What did you click, what happened, and what should happen instead?"
                                        className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/30"
                                    />
                                </div>

                                {/* Target Element Picker Badge */}
                                <div className="rounded-2xl border border-border bg-muted/40 p-3.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-foreground">Target Element / React Component</span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsOpen(false);
                                                    setIsFrozen(false);
                                                    setIsPicking(true);
                                                }}
                                                className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1 font-semibold hover:bg-muted cursor-pointer"
                                            >
                                                <Crosshair className="h-3 w-3 text-blue-500" />
                                                <span>{pickedElement ? 'Re-pick' : 'Pick Element'}</span>
                                            </button>
                                            {pickedElement && (
                                                <button
                                                    type="button"
                                                    onClick={() => setPickedElement(null)}
                                                    className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {pickedElement ? (
                                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                                            {formatReactGrabSnippet(pickedElement)}
                                        </pre>
                                    ) : (
                                        <p className="mt-1 text-[11px] text-muted-foreground">
                                            Click Pick Element to highlight any button, card, or icon (use ↑/↓ for parent containers).
                                        </p>
                                    )}
                                </div>

                                {/* Screenshot + Upgraded Multi-Tool Annotator */}
                                <div className="rounded-2xl border border-border bg-muted/40 p-3.5 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-foreground">
                                            Screenshot {capturingShot ? '(Capturing...)' : '(or Ctrl+V paste)'}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {screenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAnnotating((prev) => !prev)}
                                                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-semibold cursor-pointer ${
                                                        annotating
                                                            ? 'border-rose-500 bg-rose-500 text-white'
                                                            : 'border-border bg-card hover:bg-muted'
                                                    }`}
                                                >
                                                    <Pencil className="h-3 w-3" />
                                                    <span>{annotating ? 'Done Drawing' : 'Annotate'}</span>
                                                </button>
                                            )}
                                            {annotationHistory.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={handleUndoAnnotation}
                                                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 font-semibold hover:bg-muted cursor-pointer"
                                                >
                                                    <Undo2 className="h-3 w-3" />
                                                    <span>Undo</span>
                                                </button>
                                            )}
                                            {rawScreenshotUrl && screenshotUrl !== rawScreenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setScreenshotUrl(rawScreenshotUrl);
                                                        setAnnotationHistory([]);
                                                        setAnnotating(false);
                                                    }}
                                                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 font-semibold hover:bg-muted cursor-pointer"
                                                >
                                                    <RotateCcw className="h-3 w-3" />
                                                    <span>Reset</span>
                                                </button>
                                            )}
                                            <label className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 font-semibold hover:bg-muted cursor-pointer">
                                                <Upload className="h-3 w-3" />
                                                <span>Upload</span>
                                                <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
                                            </label>
                                            {screenshotUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setScreenshotUrl(null);
                                                        setAnnotationHistory([]);
                                                        setAnnotating(false);
                                                    }}
                                                    className="text-muted-foreground hover:text-rose-500 cursor-pointer p-1"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {annotating && screenshotUrl && (
                                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5">
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
                                                        { id: 'rect', label: 'Box', icon: Square },
                                                        { id: 'pen', label: 'Pen', icon: Pencil },
                                                    ] as const
                                                ).map((tool) => {
                                                    const Icon = tool.icon;
                                                    return (
                                                        <button
                                                            key={tool.id}
                                                            type="button"
                                                            onClick={() => setAnnotationTool(tool.id)}
                                                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                                                annotationTool === tool.id
                                                                    ? 'bg-foreground text-background'
                                                                    : 'text-muted-foreground hover:bg-muted'
                                                            }`}
                                                        >
                                                            <Icon className="h-3 w-3" />
                                                            <span>{tool.label}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                {(['#ef4444', '#f59e0b', '#2563eb'] as const).map((color) => (
                                                    <button
                                                        key={color}
                                                        type="button"
                                                        onClick={() => setAnnotationColor(color)}
                                                        style={{ backgroundColor: color }}
                                                        className={`h-4 w-4 rounded-full cursor-pointer ${
                                                            annotationColor === color ? 'ring-2 ring-offset-2 ring-foreground' : 'opacity-70'
                                                        }`}
                                                        title={`Use ${color}`}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {screenshotUrl &&
                                        (annotating ? (
                                            <canvas
                                                ref={canvasRef}
                                                onMouseDown={startDraw}
                                                onMouseMove={moveDraw}
                                                onMouseUp={endDraw}
                                                onMouseLeave={endDraw}
                                                className="max-h-60 w-full cursor-crosshair rounded-xl border border-border object-contain bg-black/5"
                                            />
                                        ) : (
                                            <img
                                                src={screenshotUrl}
                                                alt="Captured QA viewport"
                                                className="max-h-48 w-full rounded-xl border border-border object-contain bg-black/5"
                                            />
                                        ))}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                    <span className="rounded-lg bg-muted px-2 py-1">
                                        Page: <strong className="text-foreground">{currentComponent || 'Page'}</strong>
                                    </span>
                                    <span className="rounded-lg bg-muted px-2 py-1">
                                        API calls: <strong className="text-foreground">{recentNetwork.length}</strong>
                                        {failedCount > 0 && <span className="text-rose-500"> ({failedCount} failed)</span>}
                                    </span>
                                    <span className="rounded-lg bg-muted px-2 py-1">
                                        Console errors:{' '}
                                        <strong className={recentErrors.length > 0 ? 'text-rose-500' : 'text-foreground'}>
                                            {recentErrors.length}
                                        </strong>
                                    </span>
                                    <span className="rounded-lg bg-muted px-2 py-1">Laravel logs auto-attached</span>
                                </div>

                                <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="rounded-xl border border-border px-4 py-2 font-semibold hover:bg-muted cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-4 py-2 font-semibold text-background hover:opacity-90 disabled:opacity-50 cursor-pointer"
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
