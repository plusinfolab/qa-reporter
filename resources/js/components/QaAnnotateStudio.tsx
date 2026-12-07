import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ArrowUpRight,
    Check,
    EyeOff,
    Pencil,
    RotateCcw,
    Square,
    Type,
    Undo2,
} from 'lucide-react';
import {
    applyRedactBlock,
    drawCanvasArrow,
    drawCanvasCalloutText,
    type AnnotationColor,
    type AnnotationTool,
} from '../qa-helpers';

interface QaAnnotateStudioProps {
    initialUrl: string;
    rawUrl: string | null;
    onApply: (annotatedDataUrl: string) => void;
    onClose: () => void;
}

export default function QaAnnotateStudio({
    initialUrl,
    rawUrl,
    onApply,
    onClose,
}: QaAnnotateStudioProps) {
    const [studioDraftUrl, setStudioDraftUrl] = useState<string>(initialUrl);
    const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('arrow');
    const [annotationColor, setAnnotationColor] = useState<AnnotationColor>('#ef4444');
    const [annotationHistory, setAnnotationHistory] = useState<string[]>([]);
    const [pendingTextAnchor, setPendingTextAnchor] = useState<{
        xPct: number;
        yPct: number;
        cx: number;
        cy: number;
    } | null>(null);
    const [calloutText, setCalloutText] = useState('');

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);
    const drawOriginRef = useRef<{ x: number; y: number } | null>(null);
    const drawSnapshotRef = useRef<ImageData | null>(null);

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
        drawImageToCanvas(initialUrl);
    }, [drawImageToCanvas, initialUrl]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (pendingTextAnchor) {
                    setPendingTextAnchor(null);
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose, pendingTextAnchor]);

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

    return (
        <div
            data-qa-reporter-ignore="true"
            className="qa-animate-in pointer-events-auto fixed inset-0 z-[2147483645] flex flex-col bg-black/95 text-white backdrop-blur"
        >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                        Annotate Studio
                    </span>
                    {(
                        [
                            ['arrow', 'Arrow', ArrowUpRight],
                            ['rect', 'Box', Square],
                            ['text', 'Text Label', Type],
                            ['redact', 'Blur/Redact PII', EyeOff],
                            ['pen', 'Freehand', Pencil],
                        ] as Array<[AnnotationTool, string, React.ComponentType<{ className?: string }>]>
                    ).map(([toolId, label, Icon]) => (
                        <button
                            key={toolId}
                            type="button"
                            onClick={() => setAnnotationTool(toolId)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                annotationTool === toolId
                                    ? 'bg-emerald-600 text-white shadow'
                                    : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                            }`}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{label}</span>
                        </button>
                    ))}

                    <div className="mx-2 h-5 w-px bg-white/15" />

                    {(['#ef4444', '#f59e0b', '#2563eb', '#10b981'] as AnnotationColor[]).map((c) => (
                        <button
                            key={c}
                            type="button"
                            onClick={() => setAnnotationColor(c)}
                            style={{ backgroundColor: c }}
                            className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                                annotationColor === c ? 'border-white scale-110' : 'border-transparent opacity-70'
                            }`}
                        />
                    ))}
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
                    {rawUrl && (
                        <button
                            type="button"
                            onClick={() => {
                                setStudioDraftUrl(rawUrl);
                                setAnnotationHistory([]);
                                setPendingTextAnchor(null);
                                drawImageToCanvas(rawUrl);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 cursor-pointer"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => onApply(studioDraftUrl)}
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
                            className="absolute z-10 flex items-center gap-1.5 rounded-xl border border-white/20 bg-zinc-900 p-1.5 shadow-2xl"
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
                                className="w-44 rounded-lg bg-zinc-800 px-2.5 py-1 text-xs text-white outline-none"
                            />
                            <button
                                type="button"
                                onClick={stampCalloutText}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                                Stamp
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
