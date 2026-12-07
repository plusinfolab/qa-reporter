import React from 'react';
import { CheckCircle2, ClipboardList, Loader2, X } from 'lucide-react';
import type { MyReportSummary } from '../qa-helpers';

interface QaMyReportsModalProps {
    loading: boolean;
    items: MyReportSummary[];
    onClose: () => void;
    onAction: (reportId: number, action: 'verify' | 'reopen') => void;
}

export default function QaMyReportsModal({
    loading,
    items,
    onClose,
    onAction,
}: QaMyReportsModalProps) {
    return (
        <div
            data-qa-reporter-ignore="true"
            className="qa-animate-in pointer-events-auto fixed bottom-16 right-4 z-[99998] flex max-h-[75vh] w-[420px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-black/95 text-white shadow-2xl backdrop-blur-md"
        >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-amber-400" />
                    <h3 className="text-xs font-semibold text-white">My Submitted QA Reports</h3>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>

            <div className="qa-slim-scroll flex-1 space-y-2 overflow-y-auto p-3.5 text-xs">
                {loading ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                        <span>Loading your reports...</span>
                    </div>
                ) : items.length === 0 ? (
                    <div className="py-8 text-center text-zinc-400">
                        You haven&apos;t submitted any reports in this session yet.
                    </div>
                ) : (
                    items.map((item) => (
                        <div
                            key={item.id}
                            className="rounded-xl border border-white/10 bg-zinc-900/80 p-3 space-y-1.5"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-bold text-emerald-400">
                                    {item.reference}
                                </span>
                                <span className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-300">
                                    {item.status.replace('_', ' ')}
                                </span>
                            </div>
                            <div className="text-xs font-semibold text-zinc-100">{item.title}</div>
                            {item.resolution_notes && (
                                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
                                    Dev note ({item.resolved_by || 'Team'}): {item.resolution_notes}
                                </div>
                            )}
                            {item.status === 'resolved' && (
                                <div className="flex items-center gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => onAction(item.id, 'verify')}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                    >
                                        <CheckCircle2 className="h-3 w-3" />
                                        <span>Verify Fix</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onAction(item.id, 'reopen')}
                                        className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                                    >
                                        Still Broken
                                    </button>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
