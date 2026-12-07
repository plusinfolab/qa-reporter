import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ArrowDown,
    ArrowUp,
    Check,
    Crosshair,
    Lock,
    MessageSquare,
    Trash2,
    Unlock,
    X,
} from 'lucide-react';
import {
    formatReactGrabSnippet,
    inspectDomElement,
    normalizeHoverTarget,
} from '../element-inspector';
import type { PickedTargetItem } from '../qa-helpers';
import { captureElementScreenshot } from '../screenshot';

interface QaPickerLayerProps {
    isPicking: boolean;
    pickedTargets: PickedTargetItem[];
    pickedDomElementsRef: React.MutableRefObject<Map<string, Element>>;
    onUpdatePickedTargets: React.Dispatch<React.SetStateAction<PickedTargetItem[]>>;
    onExitPicking: () => void;
    onOpenComposer: () => void;
    onShowNotice: (msg: string) => void;
}

export default function QaPickerLayer({
    isPicking,
    pickedTargets,
    pickedDomElementsRef,
    onUpdatePickedTargets,
    onExitPicking,
    onOpenComposer,
    onShowNotice,
}: QaPickerLayerProps) {
    const [isFrozen, setIsFrozen] = useState(false);
    const [editingTargetIdx, setEditingTargetIdx] = useState<number | null>(null);
    const [showTargetsDrawer, setShowTargetsDrawer] = useState(false);

    const overlayBoxRef = useRef<HTMLDivElement | null>(null);
    const currentHoverElementRef = useRef<Element | null>(null);
    const pinnedBoxDomRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const childHistoryRef = useRef<Element[]>([]);
    const pinnedChildHistoryRef = useRef<Map<string, Element[]>>(new Map());
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
    const frozenRef = useRef(false);
    const rafIdRef = useRef<number | null>(null);
    const scrollSyncRafRef = useRef<number | null>(null);

    useEffect(() => {
        frozenRef.current = isFrozen;
    }, [isFrozen]);

    const hidePickerOverlay = useCallback(() => {
        if (overlayBoxRef.current) {
            overlayBoxRef.current.style.opacity = '0';
        }
        currentHoverElementRef.current = null;
        childHistoryRef.current = [];
    }, []);

    const paintTargetOverlay = useCallback((element: Element | null, clearHoverRef = true) => {
        const boxEl = overlayBoxRef.current;
        if (!boxEl) {
            return;
        }

        if (!element || !document.contains(element) || element.closest('[data-qa-reporter-ignore="true"]')) {
            boxEl.style.opacity = '0';
            if (clearHoverRef) {
                currentHoverElementRef.current = null;
            }
            return;
        }

        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) {
            boxEl.style.opacity = '0';
            return;
        }

        boxEl.style.opacity = '1';
        boxEl.style.transform = `translate3d(${Math.round(Math.max(0, rect.left))}px, ${Math.round(Math.max(0, rect.top))}px, 0)`;
        boxEl.style.width = `${Math.max(4, Math.round(rect.width))}px`;
        boxEl.style.height = `${Math.max(4, Math.round(rect.height))}px`;

        currentHoverElementRef.current = element;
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
    }, [pickedDomElementsRef]);

    const replacePinnedTargetElement = useCallback(
        (targetIdx: number, nextEl: Element) => {
            const existing = pickedTargets[targetIdx];
            if (!existing) {
                return;
            }
            const uid = existing.uid || `qa-t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            pickedDomElementsRef.current.set(uid, nextEl);
            const info = inspectDomElement(nextEl);
            onUpdatePickedTargets((prev) =>
                prev.map((item, i) =>
                    i === targetIdx
                        ? {
                              ...info,
                              uid,
                              note: item.note,
                              page_path: item.page_path || (typeof window !== 'undefined' ? window.location.pathname : undefined),
                              screenshot_data_url: item.screenshot_data_url ?? null,
                          }
                        : item,
                ),
            );
            window.requestAnimationFrame(syncPinnedOverlays);

            void captureElementScreenshot(nextEl).then((shot) => {
                if (!shot) {
                    return;
                }
                onUpdatePickedTargets((prev) =>
                    prev.map((t) => (t.uid === uid ? { ...t, screenshot_data_url: shot } : t)),
                );
            });
        },
        [onUpdatePickedTargets, pickedDomElementsRef, pickedTargets, syncPinnedOverlays],
    );

    const stepTargetParent = useCallback(() => {
        if (!frozenRef.current && (editingTargetIdx !== null || pickedTargets.length > 0)) {
            const targetIdx = editingTargetIdx ?? pickedTargets.length - 1;
            const targetItem = pickedTargets[targetIdx];
            const uid = targetItem?.uid;
            const currentEl = uid ? pickedDomElementsRef.current.get(uid) : null;
            const parent = currentEl?.parentElement;
            if (uid && currentEl && parent && parent !== document.documentElement && !parent.closest('[data-qa-reporter-ignore="true"]')) {
                const hist = pinnedChildHistoryRef.current.get(uid) ?? [];
                hist.push(currentEl);
                pinnedChildHistoryRef.current.set(uid, hist);
                replacePinnedTargetElement(targetIdx, parent);
                return;
            }
        }

        const current = currentHoverElementRef.current;
        if (!current?.parentElement || current.parentElement === document.documentElement) {
            return;
        }
        if (current.parentElement.closest('[data-qa-reporter-ignore="true"]')) {
            return;
        }
        childHistoryRef.current.push(current);
        paintTargetOverlay(current.parentElement, false);
    }, [editingTargetIdx, paintTargetOverlay, pickedDomElementsRef, pickedTargets, replacePinnedTargetElement]);

    const stepTargetChild = useCallback(() => {
        if (!frozenRef.current && (editingTargetIdx !== null || pickedTargets.length > 0)) {
            const targetIdx = editingTargetIdx ?? pickedTargets.length - 1;
            const targetItem = pickedTargets[targetIdx];
            const uid = targetItem?.uid;
            const hist = uid ? pinnedChildHistoryRef.current.get(uid) : undefined;
            const prevChild = hist?.pop();
            if (uid && prevChild && document.contains(prevChild)) {
                replacePinnedTargetElement(targetIdx, prevChild);
                return;
            }
            const currentEl = uid ? pickedDomElementsRef.current.get(uid) : null;
            const firstChild = currentEl?.firstElementChild;
            if (firstChild && !firstChild.closest('[data-qa-reporter-ignore="true"]')) {
                replacePinnedTargetElement(targetIdx, firstChild);
                return;
            }
        }

        const previous = childHistoryRef.current.pop();
        if (previous && document.contains(previous)) {
            paintTargetOverlay(previous, false);
            return;
        }
        const firstChild = currentHoverElementRef.current?.firstElementChild;
        if (firstChild && !firstChild.closest('[data-qa-reporter-ignore="true"]')) {
            paintTargetOverlay(firstChild, false);
        }
    }, [editingTargetIdx, paintTargetOverlay, pickedDomElementsRef, pickedTargets, replacePinnedTargetElement]);

    const handleSelectHoveredTarget = useCallback(
        (target: Element, copyOnly: boolean) => {
            const info = inspectDomElement(target);

            if (copyOnly) {
                setIsFrozen(false);
                hidePickerOverlay();
                onExitPicking();
                const snippet = formatReactGrabSnippet(info);
                void navigator.clipboard?.writeText(snippet);
                onShowNotice('Copied target context to clipboard.');
                return;
            }

            const uid = `qa-t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            pickedDomElementsRef.current.set(uid, target);

            const item: PickedTargetItem = {
                ...info,
                uid,
                screenshot_data_url: null,
                page_path: typeof window !== 'undefined' ? window.location.pathname : undefined,
            };

            onUpdatePickedTargets((prev) => {
                const next = [...prev, item];
                setEditingTargetIdx(next.length - 1);
                setShowTargetsDrawer(false);
                return next;
            });

            void captureElementScreenshot(target).then((shot) => {
                if (!shot) {
                    return;
                }
                onUpdatePickedTargets((prev) =>
                    prev.map((t) => (t.uid === uid ? { ...t, screenshot_data_url: shot } : t)),
                );
            });
        },
        [hidePickerOverlay, onExitPicking, onShowNotice, onUpdatePickedTargets, pickedDomElementsRef],
    );

    // ResizeObserver for pinned elements inside dynamic layouts / tables / containers
    useEffect(() => {
        if (!isPicking || pickedTargets.length === 0 || typeof ResizeObserver === 'undefined') {
            return;
        }
        const observer = new ResizeObserver(() => {
            if (scrollSyncRafRef.current === null) {
                scrollSyncRafRef.current = window.requestAnimationFrame(() => {
                    scrollSyncRafRef.current = null;
                    syncPinnedOverlays();
                });
            }
        });
        pickedDomElementsRef.current.forEach((el) => {
            if (document.contains(el)) {
                observer.observe(el);
            }
        });
        return () => observer.disconnect();
    }, [isPicking, pickedDomElementsRef, pickedTargets, syncPinnedOverlays]);

    useEffect(() => {
        if (!isPicking) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            const eventTargetEl = event.target as HTMLElement | null;
            const activeShadowEl = document.activeElement?.shadowRoot?.activeElement as HTMLElement | null;
            const isTypingInInlineComment = Boolean(
                eventTargetEl?.closest('[data-qa-reporter-ignore="true"] input, [data-qa-reporter-ignore="true"] textarea') ||
                    activeShadowEl?.matches('input, textarea'),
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
                setIsFrozen(false);
                hidePickerOverlay();
                onExitPicking();
                return;
            }

            if (event.key.toLowerCase() === 'f') {
                event.preventDefault();
                setIsFrozen((prev) => {
                    const next = !prev;
                    frozenRef.current = next;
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

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [editingTargetIdx, handleSelectHoveredTarget, hidePickerOverlay, isPicking, onExitPicking, stepTargetChild, stepTargetParent]);

    useEffect(() => {
        if (!isPicking) {
            hidePickerOverlay();
            return;
        }

        const handlePointerMove = (event: PointerEvent) => {
            lastPointerRef.current = { x: event.clientX, y: event.clientY };
            if (frozenRef.current || rafIdRef.current !== null) {
                return;
            }
            rafIdRef.current = window.requestAnimationFrame(() => {
                rafIdRef.current = null;
                if (frozenRef.current || !lastPointerRef.current) {
                    return;
                }
                const el = document.elementFromPoint(lastPointerRef.current.x, lastPointerRef.current.y);
                const normalized = el ? normalizeHoverTarget(el) : null;
                if (normalized && normalized !== currentHoverElementRef.current) {
                    childHistoryRef.current = [];
                    paintTargetOverlay(normalized);
                } else if (!normalized) {
                    paintTargetOverlay(null);
                }
            });
        };

        const handleScrollOrResize = () => {
            if (scrollSyncRafRef.current === null) {
                scrollSyncRafRef.current = window.requestAnimationFrame(() => {
                    scrollSyncRafRef.current = null;
                    syncPinnedOverlays();
                });
            }

            if (!lastPointerRef.current || rafIdRef.current !== null || frozenRef.current) {
                if (frozenRef.current && currentHoverElementRef.current) {
                    paintTargetOverlay(currentHoverElementRef.current, false);
                }
                return;
            }
            rafIdRef.current = window.requestAnimationFrame(() => {
                rafIdRef.current = null;
                if (lastPointerRef.current && !frozenRef.current) {
                    const el = document.elementFromPoint(lastPointerRef.current.x, lastPointerRef.current.y);
                    const normalized = el ? normalizeHoverTarget(el) : null;
                    if (normalized) {
                        paintTargetOverlay(normalized);
                    }
                }
            });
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
            const targetEl = event.target instanceof Element ? event.target : null;
            const isOnQaOverlay = Boolean(targetEl?.closest('[data-qa-reporter-ignore="true"]'));
            if (isOnQaOverlay) {
                return;
            }

            if (event.clientX === 0 && event.clientY === 0) {
                return;
            }

            const pointEl = document.elementFromPoint(event.clientX, event.clientY);
            if (pointEl?.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            const chosen =
                (frozenRef.current ? currentHoverElementRef.current : null) ||
                (pointEl ? normalizeHoverTarget(pointEl) : null) ||
                currentHoverElementRef.current;

            if (chosen) {
                handleSelectHoveredTarget(chosen, event.shiftKey);
            }
        };

        syncPinnedOverlays();

        document.addEventListener('pointermove', handlePointerMove, true);
        document.addEventListener('click', handleClick, true);
        window.addEventListener('scroll', handleScrollOrResize, true);
        window.addEventListener('resize', handleScrollOrResize);
        window.addEventListener('wheel', handleWheel, { passive: false, capture: true });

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

    if (!isPicking) {
        return null;
    }

    return (
        <>
            {/* Sharp 1px Hover Box */}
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
                className="pointer-events-none fixed will-change-transform transition-[width,height] duration-75 ease-out"
            />

            {/* Pinned Multi-Target Overlays + Inline Multi-line Popover */}
            {pickedTargets.map((item, idx) => {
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
                                {(item.is_draft || Boolean(item.note && item.note.trim())) && (
                                    <span className="rounded bg-amber-500/20 px-1 py-0.2 font-sans text-[9px] font-semibold text-amber-300">
                                        Draft
                                    </span>
                                )}
                                <span className="max-w-[140px] truncate font-sans text-zinc-200">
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
                                    onUpdatePickedTargets((prev) => prev.filter((_, i) => i !== idx));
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
                                className={`qa-animate-in pointer-events-auto absolute w-80 rounded-xl border border-white/15 bg-black/95 p-3 text-white shadow-2xl backdrop-blur-md space-y-2.5 ${
                                    alignPopoverRight ? 'right-0' : 'left-0'
                                } ${showPopoverAbove ? 'bottom-full mb-6' : 'top-full mt-1.5'}`}
                            >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                                            Pin #{idx + 1}
                                        </span>
                                        {(item.is_draft || Boolean(item.note && item.note.trim())) && (
                                            <span className="rounded bg-amber-500/20 border border-amber-500/30 px-1.5 py-0.2 font-sans text-[9px] font-semibold text-amber-300">
                                                Draft
                                            </span>
                                        )}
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
                                                onUpdatePickedTargets((prev) => prev.filter((_, i) => i !== idx));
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
                                        onUpdatePickedTargets((prev) =>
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
            <div
                data-qa-reporter-ignore="true"
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{ zIndex: 2147483647 }}
                className="pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2"
            >
                {showTargetsDrawer && pickedTargets.length > 0 && (
                    <div className="qa-animate-in w-[340px] max-w-[92vw] rounded-2xl border border-white/15 bg-black/95 p-3 text-xs text-white shadow-2xl backdrop-blur-md space-y-2">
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
                                                Pin #{idx + 1}
                                            </span>
                                            {(t.is_draft || Boolean(t.note && t.note.trim())) && (
                                                <span className="shrink-0 rounded bg-amber-500/20 border border-amber-500/30 px-1.5 py-0.5 font-sans text-[9px] font-semibold text-amber-300">
                                                    {t.page_path && typeof window !== 'undefined' && t.page_path !== window.location.pathname
                                                        ? `Draft · ${t.page_path}`
                                                        : 'Draft'}
                                                </span>
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (t.uid) {
                                                    pickedDomElementsRef.current.delete(t.uid);
                                                    pinnedBoxDomRefs.current.delete(t.uid);
                                                    pinnedChildHistoryRef.current.delete(t.uid);
                                                }
                                                onUpdatePickedTargets((prev) => prev.filter((_, i) => i !== idx));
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
                                            onUpdatePickedTargets((prev) =>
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

                <div className="qa-animate-in flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-black/95 px-3 py-1.5 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
                    <Crosshair className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                    <span className="hidden sm:inline text-[11px] text-zinc-300">Pick &amp; annotate</span>

                    <div className="mx-0.5 h-3.5 w-px bg-white/15" />

                    {pickedTargets.length > 0 && (
                        <>
                            <button
                                type="button"
                                onClick={() => setShowTargetsDrawer((prev) => !prev)}
                                title="View & edit all pinned element comments"
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] cursor-pointer transition-colors ${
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
                                onClick={() => {
                                    setIsFrozen(false);
                                    setEditingTargetIdx(null);
                                    setShowTargetsDrawer(false);
                                    onOpenComposer();
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer transition-colors"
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
                        className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/20 cursor-pointer transition-colors"
                    >
                        <ArrowUp className="h-3 w-3" />
                        <span className="hidden md:inline">Parent</span>
                    </button>
                    <button
                        type="button"
                        onClick={stepTargetChild}
                        title="Narrow back down to child element (ArrowDown / ])"
                        className="inline-flex items-center justify-center rounded-full bg-white/10 p-1 text-[11px] text-zinc-200 hover:bg-white/20 cursor-pointer transition-colors"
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
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] cursor-pointer transition-colors ${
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
                            setIsFrozen(false);
                            setEditingTargetIdx(null);
                            setShowTargetsDrawer(false);
                            hidePickerOverlay();
                            onExitPicking();
                        }}
                        title="Exit picker (Esc)"
                        className="rounded-full bg-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-rose-500/30 hover:text-white cursor-pointer transition-colors"
                    >
                        Esc
                    </button>
                </div>
            </div>
        </>
    );
}
