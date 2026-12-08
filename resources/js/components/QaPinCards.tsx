import React, { useState } from 'react';
import { Check, Code2, Copy, ExternalLink, Maximize2, MessageSquare } from 'lucide-react';

export interface PinTargetRecord {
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
    layout?: {
        viewport?: string;
        quadrant?: string;
        parent_display?: string;
        parent_flex_dir?: string;
        parent_justify?: string;
        parent_gap?: string;
        parent_bounds?: { x: number; y: number; width: number; height: number };
        css?: { height?: string; border_radius?: string; font_size?: string; display?: string };
    } | null;
}

export interface PinMatchedCodeRecord {
    file: string;
    line: number;
    ide_url?: string | null;
    target_index?: number;
    note?: string | null;
    selector?: string | null;
    matched_by: string;
    snippet: string;
}

interface QaPinCardsProps {
    reportId: number;
    prefix: string;
    targets: PinTargetRecord[];
    matchedComponents: PinMatchedCodeRecord[];
    copiedKey: string | null;
    onCopy: (key: string, text: string) => void;
    onZoomImage: (url: string) => void;
}

export default function QaPinCards({
    reportId,
    prefix,
    targets,
    matchedComponents,
    copiedKey,
    onCopy,
    onZoomImage,
}: QaPinCardsProps) {
    const [expandedSnippetIdx, setExpandedSnippetIdx] = useState<number | null>(null);

    if (targets.length === 0) {
        return null;
    }

    return (
        <div className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Pinned Elements &amp; Crops ({targets.length})
                </h3>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Click any preview to zoom</span>
            </div>

            <div className={`grid grid-cols-1 gap-3 ${targets.length > 1 ? 'xl:grid-cols-2' : ''}`}>
                {targets.map((target, idx) => {
                    const pinNumber = idx + 1;
                    const match =
                        matchedComponents.find((m) => Number(m.target_index) === pinNumber) ??
                        matchedComponents[idx] ??
                        null;
                    const cropUrl = target.screenshot_path
                        ? `${prefix}/reports/${reportId}/target-screenshot/${idx}`
                        : null;
                    const isSnippetOpen = expandedSnippetIdx === idx;

                    return (
                        <div
                            key={`pin-card-${idx}-${target.selector || 'el'}`}
                            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-[#141926] space-y-2.5"
                        >
                            {/* Top Pin Header */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                        Pin #{pinNumber}
                                    </span>
                                    {target.tag && (
                                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                            &lt;{target.tag}&gt;
                                        </span>
                                    )}
                                    {target.bounds && (
                                        <span className="font-mono text-[10px] text-slate-400">
                                            {target.bounds.width}×{target.bounds.height}
                                        </span>
                                    )}
                                    {target.layout?.quadrant && (
                                        <span
                                            title={`Viewport ${target.layout.viewport || ''}${target.layout.parent_display ? ` · parent ${target.layout.parent_display}` : ''}`}
                                            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                        >
                                            {target.layout.quadrant}
                                            {target.layout.parent_justify ? ` · ${target.layout.parent_justify}` : ''}
                                            {target.layout.css?.border_radius ? ` · r:${target.layout.css.border_radius}` : ''}
                                        </span>
                                    )}
                                    {target.control_state?.disabled && (
                                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                            disabled
                                        </span>
                                    )}
                                    {target.control_state?.validation_message && (
                                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-700 dark:text-rose-300">
                                            {target.control_state.validation_message}
                                        </span>
                                    )}
                                    {target.control_state?.form_invalid_fields &&
                                        target.control_state.form_invalid_fields.length > 0 && (
                                            <span className="rounded bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-600 dark:text-rose-400">
                                                invalid: {target.control_state.form_invalid_fields.join(', ')}
                                            </span>
                                        )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                    {target.selector && (
                                        <button
                                            type="button"
                                            onClick={() => onCopy(`pin-sel-${idx}`, target.selector!)}
                                            title={target.selector}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            {copiedKey === `pin-sel-${idx}` ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                            ) : (
                                                <Copy className="h-3 w-3" />
                                            )}
                                            <span>Selector</span>
                                        </button>
                                    )}
                                    {match?.ide_url && (
                                        <a
                                            href={match.ide_url}
                                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500"
                                        >
                                            <ExternalLink className="h-3 w-3" />
                                            <span>Open IDE</span>
                                        </a>
                                    )}
                                </div>
                            </div>

                            {/* Reporter Note */}
                            {target.note && (
                                <div className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100">
                                    <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    <p className="whitespace-pre-wrap leading-relaxed">{target.note}</p>
                                </div>
                            )}

                            {/* Cropped Element Preview */}
                            {cropUrl && (
                                <button
                                    type="button"
                                    onClick={() => onZoomImage(cropUrl)}
                                    className="group relative block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100/80 p-1.5 dark:border-slate-800 dark:bg-slate-950 cursor-zoom-in"
                                >
                                    <img
                                        src={cropUrl}
                                        alt={`Pin #${pinNumber} component crop`}
                                        className="mx-auto max-h-48 w-auto max-w-full rounded object-contain"
                                    />
                                    <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                                        <Maximize2 className="h-2.5 w-2.5" />
                                        <span>Zoom</span>
                                    </span>
                                </button>
                            )}

                            {/* Pinpointed Source File + Expandable Snippet */}
                            {match && (
                                <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/70 space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                        <div className="flex min-w-0 items-center gap-1.5 font-mono">
                                            <Code2 className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                                            <button
                                                type="button"
                                                onClick={() => onCopy(`pin-file-${idx}`, `${match.file}:${match.line}`)}
                                                title="Copy file:line"
                                                className="truncate font-semibold text-slate-800 hover:text-blue-600 dark:text-slate-200 dark:hover:text-blue-400 cursor-pointer"
                                            >
                                                {match.file}:{match.line}
                                            </button>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setExpandedSnippetIdx(isSnippetOpen ? null : idx)}
                                            className="shrink-0 text-[10px] font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                                        >
                                            {isSnippetOpen ? 'Hide snippet' : 'Code snippet'}
                                        </button>
                                    </div>
                                    {isSnippetOpen && match.snippet && (
                                        <pre className="qa-console-scroll overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[10px] leading-relaxed text-slate-100">
                                            {match.snippet}
                                        </pre>
                                    )}
                                </div>
                            )}

                            {!match && target.selector && (
                                <div className="truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                                    {target.selector}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
