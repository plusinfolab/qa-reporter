import axios from 'axios';

export type ErrorTier = 'critical' | 'api_error' | 'background';

export interface CapturedNetworkCall {
    method: string;
    url: string;
    status: number | null;
    ok: boolean;
    duration_ms: number;
    request_id?: string | null;
    error_excerpt?: string | null;
    source: 'axios' | 'fetch' | 'inertia';
    timestamp: string;
    tier?: ErrorTier | null;
    count?: number;
    triggered_by?: string | null;
}

export interface CapturedConsoleError {
    level: 'error' | 'warn' | 'exception' | 'rejection';
    message: string;
    source?: string;
    stack?: string;
    timestamp: string;
    tier?: ErrorTier;
    count?: number;
    triggered_by?: string | null;
}

export interface CapturedBreadcrumb {
    type: 'click' | 'navigate' | 'submit' | 'input' | 'error';
    label: string;
    target?: string | null;
    path?: string | null;
    timestamp: string;
}

export interface CrashSignal {
    summary: string;
    detail?: string;
    kind: 'api_500' | 'js_error';
}

export interface QaReporterConfig {
    enabled: boolean;
    appName?: string;
    editor?: string;
    submitUrl?: string;
    csrfUrl?: string;
    myReportsUrl?: string;
    triageUrl?: string;
    canAccessTriage?: boolean;
    environment?: string;
    reporter?: {
        name?: string | null;
        email?: string | null;
        guard?: string | null;
        role?: string | null;
    } | null;
}

const MAX_ITEMS = 40;
const MAX_BREADCRUMBS = 35;
const networkBuffer: CapturedNetworkCall[] = [];
const consoleBuffer: CapturedConsoleError[] = [];
const breadcrumbBuffer: CapturedBreadcrumb[] = [];
const crashListeners = new Set<(signal: CrashSignal) => void>();
let installed = false;
let lastRequestId: string | null = null;
let lastActionContext: { label: string; atMs: number } | null = null;

function pushLimited<T>(list: T[], item: T, limit = MAX_ITEMS): void {
    list.push(item);
    if (list.length > limit) {
        list.splice(0, list.length - limit);
    }
}

export function sanitizeText(value: unknown, maxLen = 800): string {
    const raw =
        typeof value === 'string'
            ? value
            : value instanceof Error
              ? `${value.name}: ${value.message}`
              : (() => {
                    try {
                        return JSON.stringify(value);
                    } catch {
                        return String(value);
                    }
                })();

    const redacted = (raw || '')
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
        .replace(
            /(["']?(?:password|secret|token|api[_-]?key|authorization|cookie|xsrf|csrf)["']?\s*[:=]\s*["']?)([^"'\s,&;]+)/gi,
            '$1[REDACTED]',
        );

    return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted;
}

function isSelfQaUrl(url: string): boolean {
    return url.includes('/_qa/') || url.endsWith('/_qa');
}

function parseUrlString(input: RequestInfo | URL): string {
    if (typeof input === 'string') {
        return input;
    }
    if (input instanceof URL) {
        return input.toString();
    }
    return input?.url || '';
}

function activeActionWithin(windowMs = 2500): string | null {
    if (!lastActionContext) {
        return null;
    }
    if (performance.now() - lastActionContext.atMs <= windowMs) {
        return lastActionContext.label;
    }
    return null;
}

/**
 * Classifies failed network requests cleanly so missing images, canceled aborts,
 * third-party fonts/analytics, or silent background polls don't trigger noisy false alarms,
 * while still keeping background fails inspectable when needed.
 */
function classifyNetworkFailure(entry: Pick<CapturedNetworkCall, 'method' | 'url' | 'status' | 'ok' | 'error_excerpt' | 'source'>): ErrorTier | null {
    if (entry.ok && (entry.status ?? 200) < 400) {
        return null;
    }

    const status = entry.status ?? 0;
    const lowerUrl = entry.url.toLowerCase();
    const excerpt = (entry.error_excerpt || '').toLowerCase();

    if (excerpt.includes('aborterror') || excerpt.includes('err_canceled') || excerpt.includes('canceled')) {
        return 'background';
    }

    // Aborted or blocked external third-party calls (e.g. reCAPTCHA / analytics iframes) are background noise.
    if (status === 0 && typeof window !== 'undefined') {
        try {
            const parsedUrl = new URL(entry.url, window.location.origin);
            if (parsedUrl.host && parsedUrl.host !== window.location.host) {
                return 'background';
            }
        } catch {
            // Keep default classification for malformed URLs.
        }
    }

    const isStaticAsset = /\.(svg|png|jpe?g|webp|gif|ico|woff2?|ttf|map)(\?|$)/i.test(lowerUrl)
        || /fonts\.googleapis|fonts\.gstatic|cdnfonts|googletagmanager|google-analytics|clarity\.ms|hotjar/i.test(lowerUrl);

    if (isStaticAsset && status < 500) {
        return 'background';
    }

    if (status >= 500) {
        return 'critical';
    }

    const isBackgroundPoll = entry.method === 'GET' && /unread-count|heartbeat|ping|keepalive|metrics|analytics\/track/i.test(lowerUrl);
    if (isBackgroundPoll && status !== 500) {
        return 'background';
    }

    return 'api_error';
}

function classifyConsoleFailure(entry: Pick<CapturedConsoleError, 'level' | 'message'>): ErrorTier {
    if (entry.level === 'exception' || entry.level === 'rejection') {
        return 'critical';
    }
    if (entry.level === 'warn') {
        return 'background';
    }
    return 'api_error';
}

function emitCrashSignal(signal: CrashSignal): void {
    crashListeners.forEach((listener) => {
        try {
            listener(signal);
        } catch {
            // Isolate crash listener errors.
        }
    });
}

export function subscribeCrashSignals(listener: (signal: CrashSignal) => void): () => void {
    crashListeners.add(listener);
    return () => {
        crashListeners.delete(listener);
    };
}

export function recordBreadcrumb(entry: CapturedBreadcrumb): void {
    if (entry.type === 'click' || entry.type === 'submit') {
        lastActionContext = { label: entry.label, atMs: performance.now() };
    }
    pushLimited(breadcrumbBuffer, entry, MAX_BREADCRUMBS);
}

export function getCapturedBreadcrumbs(): CapturedBreadcrumb[] {
    return [...breadcrumbBuffer];
}

export function recordNetworkCall(entry: CapturedNetworkCall): void {
    if (isSelfQaUrl(entry.url)) {
        return;
    }
    if (entry.request_id) {
        lastRequestId = entry.request_id;
    }

    const tier = entry.tier !== undefined ? entry.tier : classifyNetworkFailure(entry);
    const triggeredBy = entry.triggered_by !== undefined ? entry.triggered_by : (tier ? activeActionWithin(3000) : null);

    // Group repeated identical failures in the buffer so background polling doesn't crowd out real trace items.
    if (tier !== null) {
        const last = networkBuffer[networkBuffer.length - 1];
        if (last && !last.ok && last.method === entry.method && last.url === entry.url && last.status === entry.status) {
            last.count = (last.count ?? 1) + 1;
            last.timestamp = entry.timestamp;
            last.request_id = entry.request_id ?? last.request_id;
            return;
        }
    }

    pushLimited(networkBuffer, {
        ...entry,
        tier,
        count: entry.count ?? 1,
        triggered_by: triggeredBy,
    });

    if (tier === 'critical') {
        recordBreadcrumb({
            type: 'error',
            label: `${entry.method} ${entry.url} -> HTTP ${entry.status ?? 'ERR'}`,
            path: typeof window !== 'undefined' ? window.location.pathname : null,
            timestamp: entry.timestamp,
        });
        emitCrashSignal({
            kind: 'api_500',
            summary: `${entry.method} ${entry.url} returned HTTP ${entry.status ?? 'ERR'}`,
            detail: entry.error_excerpt || undefined,
        });
    }
}

export function recordConsoleError(entry: CapturedConsoleError): void {
    const tier = entry.tier ?? classifyConsoleFailure(entry);
    const triggeredBy = entry.triggered_by !== undefined ? entry.triggered_by : activeActionWithin(3000);

    const last = consoleBuffer[consoleBuffer.length - 1];
    if (last && last.level === entry.level && last.message === entry.message) {
        last.count = (last.count ?? 1) + 1;
        last.timestamp = entry.timestamp;
        return;
    }

    pushLimited(consoleBuffer, {
        ...entry,
        tier,
        count: entry.count ?? 1,
        triggered_by: triggeredBy,
    });

    if (tier === 'critical') {
        emitCrashSignal({
            kind: 'js_error',
            summary: entry.message,
            detail: entry.source,
        });
    }
}

export function getCapturedNetworkCalls(): CapturedNetworkCall[] {
    return [...networkBuffer];
}

export function getFailedNetworkCalls(includeBackground = true): CapturedNetworkCall[] {
    return networkBuffer.filter((call) => {
        const isFailure = !call.ok || (call.status ?? 0) >= 400;
        if (!isFailure) {
            return false;
        }
        return includeBackground ? true : call.tier !== 'background';
    });
}

export function getCapturedConsoleErrors(includeBackground = true): CapturedConsoleError[] {
    if (includeBackground) {
        return [...consoleBuffer];
    }
    return consoleBuffer.filter((err) => err.tier !== 'background');
}

export function getLastRequestId(): string | null {
    return lastRequestId;
}

function describeClickedElement(target: Element): { label: string; selectorHint: string } {
    const interactive = target.closest('button, a, [role="button"], [role="tab"], input, select, summary') || target;
    const tag = interactive.tagName.toLowerCase();
    const aria = interactive.getAttribute('aria-label');
    const nameAttr = interactive.getAttribute('name');
    const text = interactive.childElementCount <= 4 ? (interactive.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const rawLabel = aria || text || nameAttr || tag;
    const label = sanitizeText(rawLabel, 55);
    const idPart = interactive.id ? `#${interactive.id}` : '';

    return {
        label: label || `<${tag}>`,
        selectorHint: `${tag}${idPart}`,
    };
}

export function installQaTelemetry(): void {
    if (typeof window === 'undefined' || installed) {
        return;
    }
    installed = true;

    recordBreadcrumb({
        type: 'navigate',
        label: `Loaded ${window.location.pathname}`,
        path: window.location.pathname,
        timestamp: new Date().toISOString(),
    });

    const originalError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
        recordConsoleError({
            level: 'error',
            message: sanitizeText(args.map((a) => sanitizeText(a, 300)).join(' '), 900),
            timestamp: new Date().toISOString(),
        });
        originalError(...args);
    };

    const originalWarn = console.warn.bind(console);
    console.warn = (...args: unknown[]) => {
        const msg = sanitizeText(args.map((a) => sanitizeText(a, 240)).join(' '), 700);
        if (msg.toLowerCase().includes('error') || msg.toLowerCase().includes('failed')) {
            recordConsoleError({
                level: 'warn',
                message: msg,
                timestamp: new Date().toISOString(),
            });
        }
        originalWarn(...args);
    };

    window.addEventListener('error', (event) => {
        recordConsoleError({
            level: 'exception',
            message: sanitizeText(event.message || 'Uncaught window error'),
            source: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
            timestamp: new Date().toISOString(),
        });
    });

    window.addEventListener('unhandledrejection', (event) => {
        recordConsoleError({
            level: 'rejection',
            message: sanitizeText(event.reason || 'Unhandled promise rejection'),
            timestamp: new Date().toISOString(),
        });
    });

    document.addEventListener(
        'click',
        (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target || target.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }
            const { label, selectorHint } = describeClickedElement(target);
            recordBreadcrumb({
                type: 'click',
                label: `Clicked "${label}"`,
                target: selectorHint,
                path: window.location.pathname,
                timestamp: new Date().toISOString(),
            });
        },
        { capture: true, passive: true },
    );

    document.addEventListener(
        'submit',
        (event) => {
            const form = event.target instanceof HTMLFormElement ? event.target : null;
            if (!form || form.closest('[data-qa-reporter-ignore="true"]')) {
                return;
            }
            const action = form.getAttribute('action') || window.location.pathname;
            recordBreadcrumb({
                type: 'submit',
                label: `Submitted form (${sanitizeText(action, 60)})`,
                target: form.id ? `form#${form.id}` : 'form',
                path: window.location.pathname,
                timestamp: new Date().toISOString(),
            });
        },
        { capture: true, passive: true },
    );

    window.addEventListener('popstate', () => {
        recordBreadcrumb({
            type: 'navigate',
            label: `Navigated to ${window.location.pathname}`,
            path: window.location.pathname,
            timestamp: new Date().toISOString(),
        });
    });

    if (typeof window.fetch === 'function') {
        const originalFetch = window.fetch.bind(window);
        window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
            const url = parseUrlString(input);
            const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
            if (isSelfQaUrl(url)) {
                return originalFetch(input, init);
            }

            const started = performance.now();
            try {
                const res = await originalFetch(input, init);
                const durationMs = Math.round(performance.now() - started);
                const reqId = res.headers.get('X-Request-Id');
                let errorExcerpt: string | null = null;
                if (!res.ok) {
                    try {
                        errorExcerpt = sanitizeText(await res.clone().text(), 500);
                    } catch {
                        errorExcerpt = `HTTP ${res.status}`;
                    }
                }

                recordNetworkCall({
                    method,
                    url: sanitizeText(url, 300),
                    status: res.status,
                    ok: res.ok,
                    duration_ms: durationMs,
                    request_id: reqId,
                    error_excerpt: errorExcerpt,
                    source: 'fetch',
                    timestamp: new Date().toISOString(),
                });

                return res;
            } catch (error) {
                recordNetworkCall({
                    method,
                    url: sanitizeText(url, 300),
                    status: null,
                    ok: false,
                    duration_ms: Math.round(performance.now() - started),
                    error_excerpt: sanitizeText(error, 400),
                    source: 'fetch',
                    timestamp: new Date().toISOString(),
                });
                throw error;
            }
        };
    }

    axios.interceptors.request.use((config) => {
        (config as any).__qaStartedAt = performance.now();
        return config;
    });

    axios.interceptors.response.use(
        (response) => {
            const url = String(response.config?.url || '');
            const started = Number((response.config as any)?.__qaStartedAt || performance.now());
            const reqId = (response.headers?.['x-request-id'] as string | undefined) || null;
            recordNetworkCall({
                method: String(response.config?.method || 'GET').toUpperCase(),
                url: sanitizeText(url, 300),
                status: response.status,
                ok: true,
                duration_ms: Math.max(0, Math.round(performance.now() - started)),
                request_id: reqId,
                source: 'axios',
                timestamp: new Date().toISOString(),
            });
            return response;
        },
        (error) => {
            const cfg = error?.config || {};
            const url = String(cfg.url || '');
            const started = Number(cfg.__qaStartedAt || performance.now());
            const status = error?.response?.status ?? null;
            const reqId = (error?.response?.headers?.['x-request-id'] as string | undefined) || null;
            const body = error?.response?.data ? sanitizeText(error.response.data, 500) : sanitizeText(error?.message, 300);

            recordNetworkCall({
                method: String(cfg.method || 'GET').toUpperCase(),
                url: sanitizeText(url, 300),
                status,
                ok: false,
                duration_ms: Math.max(0, Math.round(performance.now() - started)),
                request_id: reqId,
                error_excerpt: body,
                source: 'axios',
                timestamp: new Date().toISOString(),
            });
            return Promise.reject(error);
        },
    );
}

export function collectDeviceContext(): Record<string, unknown> {
    if (typeof window === 'undefined') {
        return {};
    }

    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const navConnection = (navigator as unknown as { connection?: { effectiveType?: string } }).connection;

    return {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        viewport_width: window.innerWidth,
        viewport_height: window.innerHeight,
        screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}`,
        pixel_ratio: window.devicePixelRatio || 1,
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        theme,
        connection: navConnection?.effectiveType || null,
        user_agent: navigator.userAgent,
        breadcrumbs: getCapturedBreadcrumbs(),
    };
}

export function collectRedactedPageState(component: string | undefined, props: Record<string, unknown> | undefined): Record<string, unknown> {
    const safeProps: Record<string, unknown> = {};
    if (props) {
        const ignoredKeys = new Set(['csrf_token', 'languages', 'qaReporter', 'ziggy']);
        for (const [key, val] of Object.entries(props)) {
            if (ignoredKeys.has(key)) {
                continue;
            }
            if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
                safeProps[key] = typeof val === 'string' ? sanitizeText(val, 180) : val;
            } else if (Array.isArray(val)) {
                safeProps[key] = `[Array(${val.length})]`;
            } else if (typeof val === 'object') {
                const subKeys = Object.keys(val as Record<string, unknown>).slice(0, 12);
                safeProps[key] = `{${subKeys.join(', ')}}`;
            }
        }
    }

    return {
        component: component || null,
        pathname: typeof window !== 'undefined' ? window.location.pathname : null,
        query: typeof window !== 'undefined' ? window.location.search : null,
        scroll_y: typeof window !== 'undefined' ? Math.round(window.scrollY) : 0,
        prop_summary: safeProps,
    };
}
