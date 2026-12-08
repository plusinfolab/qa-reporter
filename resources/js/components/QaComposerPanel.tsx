import React from 'react';
import {
    Bug,
    Check,
    Copy,
    Crosshair,
    ExternalLink,
    FileCode2,
    Loader2,
    Pencil,
    Send,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import type { PickedTargetItem, QaErrorChip, SubmittedReceiptState } from '../qa-helpers';
import type { QaReporterConfig } from '../telemetry';

interface QaComposerPanelProps {
    config: QaReporterConfig;
    currentComponent?: string;
    canViewAgentTools: boolean;
    hasSavedDraft: boolean;
    submittedReceipt: SubmittedReceiptState | null;
    copiedPrompt: boolean;
    errorMsg: string | null;
    failedCount: number;
    backgroundCount: number;
    showBackgroundErrors: boolean;
    allErrorChips: QaErrorChip[];
    selectedErrorItems: string[];
    title: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    guestName: string;
    guestEmail: string;
    description: string;
    pickedTargets: PickedTargetItem[];
    screenshotUrl: string | null;
    capturingShot: boolean;
    shotTimeoutNote: string | null;
    breadcrumbCount: number;
    recentErrorsCount: number;
    includeTelemetry: boolean;
    autoTelemetryTriggered: boolean;
    submitting: boolean;
    onClose: () => void;
    onStartPicking: () => void;
    onToggleTelemetry: () => void;
    onCopyPrompt: (prompt: string) => void;
    onReportAnother: () => void;
    onSubmit: (e: React.FormEvent) => void;
    onToggleBackgroundErrors: () => void;
    onPrefillFailure: () => void;
    onToggleErrorChip: (baseKey: string) => void;
    onTitleChange: (val: string) => void;
    onSeverityChange: (val: 'critical' | 'high' | 'medium' | 'low') => void;
    onGuestNameChange: (val: string) => void;
    onGuestEmailChange: (val: string) => void;
    onDescriptionChange: (val: string) => void;
    onClearTargets: () => void;
    onRemoveTarget: (idx: number, uid?: string) => void;
    onUpdateTargetNote: (idx: number, note: string) => void;
    onOpenStudio: () => void;
    onUploadFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onRemoveScreenshot: () => void;
    onSkipCapture: () => void;
    onTriggerScreenshot: () => void;
    onClearDraft: () => void;
}

export default function QaComposerPanel({
    config,
    currentComponent,
    canViewAgentTools,
    hasSavedDraft,
    submittedReceipt,
    copiedPrompt,
    errorMsg,
    failedCount,
    backgroundCount,
    showBackgroundErrors,
    allErrorChips,
    selectedErrorItems,
    title,
    severity,
    guestName,
    guestEmail,
    description,
    pickedTargets,
    screenshotUrl,
    capturingShot,
    shotTimeoutNote,
    breadcrumbCount,
    recentErrorsCount,
    includeTelemetry,
    autoTelemetryTriggered,
    submitting,
    onClose,
    onStartPicking,
    onToggleTelemetry,
    onCopyPrompt,
    onReportAnother,
    onSubmit,
    onToggleBackgroundErrors,
    onPrefillFailure,
    onToggleErrorChip,
    onTitleChange,
    onSeverityChange,
    onGuestNameChange,
    onGuestEmailChange,
    onDescriptionChange,
    onClearTargets,
    onRemoveTarget,
    onUpdateTargetNote,
    onOpenStudio,
    onUploadFile,
    onRemoveScreenshot,
    onSkipCapture,
    onTriggerScreenshot,
    onClearDraft,
}: QaComposerPanelProps) {
    return (
        <div
            data-qa-reporter-ignore="true"
            className="qa-animate-in pointer-events-auto fixed bottom-16 right-4 z-[99998] flex max-h-[78vh] w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-black/95 text-white shadow-2xl backdrop-blur-md"
        >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
                        <Bug className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h2 className="truncate text-xs font-semibold text-white">Report Issue</h2>
                            {hasSavedDraft && (
                                <span className="rounded bg-amber-500/20 border border-amber-500/30 px-1.5 py-0.2 text-[9px] font-semibold text-amber-300">
                                    Draft
                                </span>
                            )}
                        </div>
                        <p className="truncate text-[10px] text-zinc-400">
                            {config.reporter
                                ? `${config.reporter.name || config.reporter.email}`
                                : currentComponent || (typeof window !== 'undefined' ? window.location.pathname : 'Current page')}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-1">
                    {!submittedReceipt && (
                        <button
                            type="button"
                            onClick={onStartPicking}
                            title="Pick & annotate elements on the page"
                            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-medium text-zinc-200 hover:bg-white/20 cursor-pointer"
                        >
                            <Crosshair className="h-3 w-3 text-emerald-400" />
                            <span>{pickedTargets.length > 0 ? '+ Pin' : 'Pick'}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            </div>

            {submittedReceipt ? (
                <div className="qa-slim-scroll flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-emerald-300">
                                Saved as {submittedReceipt.reference}
                            </span>
                            {canViewAgentTools && (
                                <a
                                    href={`${config.triageUrl || '/_qa'}?issue=${submittedReceipt.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="m-0 inline-flex items-center gap-1 bg-transparent p-0 text-[11px] font-semibold text-emerald-300 underline"
                                >
                                    <span>QA Board</span>
                                    <ExternalLink className="h-3 w-3" />
                                </a>
                            )}
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-300">
                            {canViewAgentTools
                                ? 'Copy the packet below for your coding agent or inspect it on the QA board.'
                                : 'Thanks — your report has been received. You can check status anytime in My Reports.'}
                        </p>
                    </div>

                    {canViewAgentTools && submittedReceipt.prompt && (
                        <div className="rounded-xl border border-white/10 bg-zinc-900/90 p-2.5">
                            <div className="mb-1.5 flex items-center justify-between">
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                                    Agent Prompt
                                </span>
                                <button
                                    type="button"
                                    onClick={() => submittedReceipt.prompt && onCopyPrompt(submittedReceipt.prompt)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[10px] font-semibold text-black hover:bg-zinc-200 cursor-pointer"
                                >
                                    {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                    <span>{copiedPrompt ? 'Copied' : 'Copy'}</span>
                                </button>
                            </div>
                            <pre className="qa-slim-scroll max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-zinc-300">
                                {submittedReceipt.prompt}
                            </pre>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                        <button
                            type="button"
                            onClick={onReportAnother}
                            className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
                        >
                            Report Another
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                        >
                            Done
                        </button>
                    </div>
                </div>
            ) : (
                <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
                    <div className="qa-slim-scroll flex-1 space-y-2.5 overflow-y-auto p-3.5">
                        {errorMsg && (
                            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-medium text-rose-200">
                                {errorMsg}
                            </div>
                        )}

                        {(failedCount > 0 || backgroundCount > 0) && (
                            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-semibold text-amber-300">
                                        {failedCount > 0 ? `${failedCount} error(s)` : 'Errors'}
                                        {backgroundCount > 0 ? ` · ${backgroundCount} background` : ''}
                                    </span>
                                    <div className="flex items-center gap-1">
                                        {backgroundCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={onToggleBackgroundErrors}
                                                className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-white/20 cursor-pointer"
                                            >
                                                {showBackgroundErrors ? 'Hide bg' : 'Show bg'}
                                            </button>
                                        )}
                                        {!title.trim() && (
                                            <button
                                                type="button"
                                                onClick={onPrefillFailure}
                                                className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-black hover:bg-amber-400 cursor-pointer"
                                            >
                                                Auto-fill
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="qa-slim-scroll flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                                    {allErrorChips
                                        .filter((chip) => showBackgroundErrors || !chip.isBackground)
                                        .map((chip) => {
                                            const checked = selectedErrorItems.includes(chip.baseKey);
                                            return (
                                                <button
                                                    key={chip.baseKey}
                                                    type="button"
                                                    onClick={() => onToggleErrorChip(chip.baseKey)}
                                                    className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                                                        checked
                                                            ? 'border-rose-500 bg-rose-500 text-white font-semibold'
                                                            : 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-white/25'
                                                    }`}
                                                >
                                                    <span>{checked ? '✓' : '+'}</span>
                                                    <span className="max-w-[210px] truncate">{chip.label}</span>
                                                </button>
                                            );
                                        })}
                                </div>
                            </div>
                        )}

                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                required
                                autoFocus
                                value={title}
                                onChange={(e) => onTitleChange(e.target.value)}
                                placeholder="Summary of issue *"
                                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                            />
                            <select
                                value={severity}
                                onChange={(e) => onSeverityChange(e.target.value as typeof severity)}
                                aria-label="Severity"
                                className="w-24 shrink-0 rounded-xl border border-white/10 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-emerald-500/60"
                            >
                                <option value="critical">Critical</option>
                                <option value="high">High</option>
                                <option value="medium">Medium</option>
                                <option value="low">Low</option>
                            </select>
                        </div>

                        {!config.reporter && (
                            <div className="grid grid-cols-2 gap-2">
                                <input
                                    type="text"
                                    value={guestName}
                                    onChange={(e) => onGuestNameChange(e.target.value)}
                                    placeholder="Name (optional)"
                                    className="rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                                />
                                <input
                                    type="email"
                                    value={guestEmail}
                                    onChange={(e) => onGuestEmailChange(e.target.value)}
                                    placeholder="Email (optional)"
                                    className="rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                                />
                            </div>
                        )}

                        <textarea
                            rows={2}
                            value={description}
                            onChange={(e) => onDescriptionChange(e.target.value)}
                            placeholder="Details, expected vs actual (optional)..."
                            className="qa-slim-scroll w-full resize-none rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs leading-snug text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                        />

                        {pickedTargets.length > 0 && (
                            <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-2.5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                                        <FileCode2 className="h-3.5 w-3.5 text-emerald-400" />
                                        <span>Pins ({pickedTargets.length})</span>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={onClearTargets}
                                        className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                                        title="Clear all pins"
                                    >
                                        <Trash2 className="h-3 w-3" />
                                    </button>
                                </div>

                                <div className="space-y-1.5">
                                    {pickedTargets.map((item, idx) => (
                                        <div
                                            key={item.uid || `${item.selector}-${idx}`}
                                            className="rounded-lg border border-white/10 bg-black/60 p-2 space-y-1.5"
                                        >
                                            <div className="flex items-center justify-between gap-1.5">
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                                                        Pin #{idx + 1}
                                                    </span>
                                                    {(item.is_draft || Boolean(item.note && item.note.trim())) && (
                                                        <span className="shrink-0 rounded bg-amber-500/20 border border-amber-500/30 px-1.5 py-0.2 text-[9px] font-semibold text-amber-300">
                                                            {item.page_path &&
                                                            typeof window !== 'undefined' &&
                                                            item.page_path !== window.location.pathname
                                                                ? `Draft · ${item.page_path}`
                                                                : 'Draft'}
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => onRemoveTarget(idx, item.uid)}
                                                    className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            </div>
                                            {item.screenshot_data_url && (
                                                <img
                                                    src={item.screenshot_data_url}
                                                    alt={`Pin #${idx + 1}`}
                                                    className="max-h-20 max-w-full rounded border border-white/10 bg-zinc-950 object-contain"
                                                />
                                            )}
                                            <textarea
                                                rows={2}
                                                value={item.note || ''}
                                                onChange={(e) => onUpdateTargetNote(idx, e.target.value)}
                                                placeholder={`Comment on Pin #${idx + 1}...`}
                                                className="qa-slim-scroll w-full resize-none rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] leading-snug text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60"
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {pickedTargets.length === 0 || screenshotUrl || capturingShot ? (
                            <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-2.5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold text-zinc-200">
                                        {pickedTargets.length > 0 ? 'Full Page Preview' : 'Screenshot (Ctrl+V)'}
                                    </span>
                                    <div className="flex items-center gap-1">
                                        {screenshotUrl && (
                                            <button
                                                type="button"
                                                onClick={onOpenStudio}
                                                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-medium text-white hover:bg-white/20 cursor-pointer"
                                            >
                                                <Pencil className="h-3 w-3" />
                                                <span>Annotate</span>
                                            </button>
                                        )}
                                        <label className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-white/20 cursor-pointer">
                                            <Upload className="h-3 w-3" />
                                            <span>Upload</span>
                                            <input type="file" accept="image/*" className="hidden" onChange={onUploadFile} />
                                        </label>
                                        {screenshotUrl && (
                                            <button
                                                type="button"
                                                onClick={onRemoveScreenshot}
                                                className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                                            >
                                                <Trash2 className="h-3 w-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {capturingShot && (
                                    <div className="flex items-center justify-between rounded-lg bg-black/50 px-2.5 py-1.5 text-[10px] text-zinc-400">
                                        <span className="inline-flex items-center gap-1.5">
                                            <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
                                            <span>Capturing preview...</span>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={onSkipCapture}
                                            className="font-semibold text-rose-400 hover:underline cursor-pointer"
                                        >
                                            Skip
                                        </button>
                                    </div>
                                )}

                                {shotTimeoutNote && !screenshotUrl && !capturingShot && (
                                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
                                        {shotTimeoutNote}
                                    </div>
                                )}

                                {screenshotUrl && (
                                    <img
                                        src={screenshotUrl}
                                        alt="Captured QA viewport"
                                        className="max-h-28 w-full rounded-lg border border-white/10 bg-black object-contain"
                                    />
                                )}
                            </div>
                        ) : (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-white/10 px-2.5 py-1.5 text-[10px] text-zinc-400">
                                <span>Component crops attached cleanly.</span>
                                <button
                                    type="button"
                                    onClick={onTriggerScreenshot}
                                    className="font-medium text-emerald-400 hover:underline cursor-pointer"
                                >
                                    + Full Page
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-black/95 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                            <span>{breadcrumbCount} steps</span>
                            <span>·</span>
                            <span className={failedCount + recentErrorsCount > 0 ? 'text-rose-400' : ''}>
                                {failedCount + recentErrorsCount} err
                            </span>
                            <button
                                type="button"
                                onClick={onToggleTelemetry}
                                title="Toggle attaching API calls, console errors, and Laravel server logs (auto-enables on error)"
                                className={`ml-0.5 rounded-md border px-1.5 py-0.5 text-[9px] font-semibold transition-colors cursor-pointer ${
                                    includeTelemetry
                                        ? autoTelemetryTriggered
                                            ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                        : 'border-white/15 bg-white/5 text-zinc-400 hover:text-zinc-200'
                                }`}
                            >
                                {includeTelemetry
                                    ? autoTelemetryTriggered
                                        ? 'Logs: Auto-ON'
                                        : 'Logs: ON'
                                    : 'Logs: OFF'}
                            </button>
                            {(hasSavedDraft || pickedTargets.length > 0 || title.trim() || description.trim()) && (
                                <button
                                    type="button"
                                    onClick={onClearDraft}
                                    className="ml-0.5 text-zinc-400 hover:text-rose-400 underline cursor-pointer"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submitting}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                            >
                                <Send className="h-3 w-3" />
                                <span>{submitting ? 'Sending...' : 'Submit'}</span>
                            </button>
                        </div>
                    </div>
                </form>
            )}
        </div>
    );
}
