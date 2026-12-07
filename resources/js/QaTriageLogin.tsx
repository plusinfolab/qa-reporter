import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowRight, Bug, Lock, ShieldCheck } from 'lucide-react';

interface TriageLoginProps {
    hasPasscodeConfigured: boolean;
    prefix: string;
    appName?: string;
    environment?: string;
}

function csrfToken(): string {
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

export default function QaTriageLogin({ hasPasscodeConfigured, prefix, appName, environment }: TriageLoginProps) {
    const [passcode, setPasscode] = useState('');
    const [processing, setProcessing] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        document.title = `Unlock QA Triage | ${appName || 'Application'}`;
    }, [appName]);

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setProcessing(true);
        setErrorMsg(null);
        try {
            const res = await axios.post<{ status?: string; redirect?: string }>(
                `${prefix}/login`,
                { passcode },
                { headers: { 'X-CSRF-TOKEN': csrfToken(), Accept: 'application/json' } },
            );
            window.location.assign(res.data?.redirect || prefix);
        } catch (err: unknown) {
            const axiosErr = axios.isAxiosError(err) ? err : null;
            const msg =
                (axiosErr?.response?.data as { errors?: { passcode?: string[] | string }; message?: string } | undefined)
                    ?.errors?.passcode ||
                (axiosErr?.response?.data as { message?: string } | undefined)?.message ||
                'Invalid QA triage passcode.';
            setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
        } finally {
            setProcessing(false);
        }
    };

    return (
        <>
            <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-[#0c0f16] dark:text-slate-100">
                <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#141926] sm:p-8">
                    <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm dark:bg-blue-600">
                            <Bug className="h-5 w-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h1 className="text-lg font-bold tracking-tight">QA Triage Gate</h1>
                                {environment && (
                                    <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                                        {environment}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Access screenshots, backend logs & AI agent packets
                            </p>
                        </div>
                    </div>

                    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
                        <div className="flex items-start gap-2">
                            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                            <span>
                                Any visitor on staging can submit bug reports, while full diagnostics require triage authorization.
                            </span>
                        </div>
                    </div>

                    {errorMsg && (
                        <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                            {errorMsg}
                        </div>
                    )}

                    <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
                        <div className="space-y-1.5">
                            <label htmlFor="passcode" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                Triage Passcode
                            </label>
                            <div className="relative">
                                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                <input
                                    id="passcode"
                                    type="password"
                                    required
                                    autoFocus
                                    value={passcode}
                                    onChange={(e) => setPasscode(e.target.value)}
                                    placeholder={
                                        hasPasscodeConfigured
                                            ? 'Enter QA_REPORTER_TRIAGE_PASSCODE'
                                            : 'Set QA_REPORTER_TRIAGE_PASSCODE in .env or sign in as Admin'
                                    }
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={processing}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-600 cursor-pointer"
                        >
                            <span>{processing ? 'Unlocking...' : 'Unlock QA Console'}</span>
                            <ArrowRight className="h-4 w-4" />
                        </button>
                    </form>
                </div>
            </div>
        </>
    );
}
