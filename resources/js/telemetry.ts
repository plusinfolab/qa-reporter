import axios from 'axios';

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
}

export interface CapturedConsoleError {
    level: 'error' | 'warn' | 'exception' | 'rejection';
    message: string;
    source?: string;
    stack?: string;
    timestamp: string;
}

export interface QaReporterConfig {
    enabled: boolean;
    submitUrl?: string;
    csrfUrl?: string;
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
const networkBuffer: CapturedNetworkCall[] = [];
const consoleBuffer: CapturedConsoleError[] = [];
let installed = false;
let lastRequestId: string | null = null;

function pushLimited<T>(list: T[], item: T): void {
    list.push(item);
    if (list.length > MAX_ITEMS) {
        list.splice(0, list.length - MAX_ITEMS);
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
        .replace(/(["']?(?:password|secret|token|api[_-]?key|authorization|cookie|xsrf|csrf)["']?\s*[:=]\s*["']?)([^"'\s,&;]+)/gi, '$1[REDACTED]');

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

export function recordNetworkCall(entry: CapturedNetworkCall): void {
    if (isSelfQaUrl(entry.url)) {
        return;
    }
    if (entry.request_id) {
        lastRequestId = entry.request_id;
    }
    pushLimited(networkBuffer, entry);
}

export function recordConsoleError(entry: CapturedConsoleError): void {
    pushLimited(consoleBuffer, entry);
}

export function getCapturedNetworkCalls(): CapturedNetworkCall[] {
    return [...networkBuffer];
}

export function getCapturedConsoleErrors(): CapturedConsoleError[] {
    return [...consoleBuffer];
}

export function getLastRequestId(): string | null {
    return lastRequestId;
}

export function installQaTelemetry(): void {
    if (typeof window === 'undefined' || installed) {
        return;
    }
    installed = true;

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
        if (msg.toLowerCase().includes('error') || msg.toLowerCase().includes('failed') || msg.toLowerCase().includes('warning')) {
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
            stack: event.error?.stack ? sanitizeText(event.error.stack, 1200) : undefined,
            timestamp: new Date().toISOString(),
        });
    });

    window.addEventListener('unhandledrejection', (event) => {
        const reason = event.reason;
        recordConsoleError({
            level: 'rejection',
            message: sanitizeText(reason),
            stack: reason instanceof Error && reason.stack ? sanitizeText(reason.stack, 1200) : undefined,
            timestamp: new Date().toISOString(),
        });
    });

    if (typeof window.fetch === 'function') {
        const originalFetch = window.fetch.bind(window);
        window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
            const url = parseUrlString(input);
            if (isSelfQaUrl(url)) {
                return originalFetch(input, init);
            }

            const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
            const started = performance.now();

            try {
                const response = await originalFetch(input, init);
                const requestId = response.headers.get('X-Request-Id');
                let errorExcerpt: string | null = null;

                if (!response.ok) {
                    try {
                        const clone = response.clone();
                        const text = await clone.text();
                        errorExcerpt = sanitizeText(text, 500);
                    } catch {
                        errorExcerpt = null;
                    }
                }

                recordNetworkCall({
                    method,
                    url: sanitizeText(url, 300),
                    status: response.status,
                    ok: response.ok,
                    duration_ms: Math.round(performance.now() - started),
                    request_id: requestId,
                    error_excerpt: errorExcerpt,
                    source: 'fetch',
                    timestamp: new Date().toISOString(),
                });

                return response;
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
