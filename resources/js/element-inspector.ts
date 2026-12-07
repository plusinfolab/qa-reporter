export interface PickedElementContext {
    selector: string;
    tag: string;
    id?: string | null;
    classes?: string[];
    text?: string | null;
    role?: string | null;
    aria_label?: string | null;
    href?: string | null;
    bounds: { x: number; y: number; width: number; height: number };
    react_components: string[];
    debug_source?: {
        fileName?: string;
        lineNumber?: number;
        columnNumber?: number;
    } | null;
}

type ReactFiberNode = {
    type?: unknown;
    elementType?: unknown;
    return?: ReactFiberNode | null;
    _debugSource?: {
        fileName?: string;
        lineNumber?: number;
        columnNumber?: number;
    };
    _debugOwner?: ReactFiberNode | null;
};

function findReactFiber(element: Element): ReactFiberNode | null {
    const record = element as unknown as Record<string, unknown>;
    const fiberKey = Object.keys(record).find(
        (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$'),
    );

    if (!fiberKey) {
        return null;
    }

    return (record[fiberKey] as ReactFiberNode) || null;
}

function resolveFiberName(fiber: ReactFiberNode): string | null {
    const candidate = fiber.type || fiber.elementType;
    if (!candidate || typeof candidate === 'string' || typeof candidate === 'symbol') {
        return null;
    }

    if (typeof candidate === 'function') {
        const fn = candidate as { displayName?: string; name?: string };
        return fn.displayName || fn.name || null;
    }

    if (typeof candidate === 'object') {
        const obj = candidate as { displayName?: string; render?: { displayName?: string; name?: string }; type?: { displayName?: string; name?: string } };
        return obj.displayName || obj.render?.displayName || obj.render?.name || obj.type?.displayName || obj.type?.name || null;
    }

    return null;
}

function extractReactMetadata(element: Element): {
    components: string[];
    debugSource: PickedElementContext['debug_source'];
} {
    let fiber = findReactFiber(element);
    const components: string[] = [];
    let debugSource: PickedElementContext['debug_source'] = null;
    let steps = 0;

    while (fiber && steps < 40) {
        if (!debugSource && fiber._debugSource) {
            debugSource = {
                fileName: fiber._debugSource.fileName,
                lineNumber: fiber._debugSource.lineNumber,
                columnNumber: fiber._debugSource.columnNumber,
            };
        }

        const name = resolveFiberName(fiber);
        if (name && !components.includes(name) && !['App', 'Inertia', 'Fragment', 'Suspense', 'Context.Provider'].includes(name)) {
            components.push(name);
            if (components.length >= 6) {
                break;
            }
        }

        fiber = fiber.return || null;
        steps++;
    }

    return { components, debugSource };
}

export function buildCssSelector(element: Element): string {
    const parts: string[] = [];
    let current: Element | null = element;
    let depth = 0;

    while (current && current.nodeType === Node.ELEMENT_NODE && depth < 4) {
        const tag = current.tagName.toLowerCase();
        if (tag === 'html' || tag === 'body') {
            break;
        }

        if (current.id) {
            parts.unshift(`${tag}#${CSS.escape(current.id)}`);
            break;
        }

        const dataTestId = current.getAttribute('data-testid') || current.getAttribute('data-slot');
        if (dataTestId) {
            parts.unshift(`${tag}[data-${current.getAttribute('data-testid') ? 'testid' : 'slot'}="${dataTestId}"]`);
            depth++;
            current = current.parentElement;
            continue;
        }

        const classList = Array.from(current.classList)
            .filter((cls) => cls && !cls.includes(':') && !cls.includes('[') && cls.length < 32)
            .slice(0, 2);

        const suffix = classList.length > 0 ? `.${classList.map((c) => CSS.escape(c)).join('.')}` : '';
        parts.unshift(`${tag}${suffix}`);

        current = current.parentElement;
        depth++;
    }

    return parts.join(' > ') || element.tagName.toLowerCase();
}

export function inspectDomElement(element: Element): PickedElementContext {
    const rect = element.getBoundingClientRect();
    const { components, debugSource } = extractReactMetadata(element);
    const rawText = (element.textContent || '').replace(/\s+/g, ' ').trim();

    return {
        selector: buildCssSelector(element),
        tag: element.tagName.toLowerCase(),
        id: element.id || null,
        classes: Array.from(element.classList).slice(0, 12),
        text: rawText ? rawText.slice(0, 140) : null,
        role: element.getAttribute('role'),
        aria_label: element.getAttribute('aria-label'),
        href: element instanceof HTMLAnchorElement ? element.getAttribute('href') : null,
        bounds: {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
        },
        react_components: components,
        debug_source: debugSource,
    };
}

export function formatReactGrabSnippet(ctx: PickedElementContext): string {
    const compChain = ctx.react_components.length > 0 ? ctx.react_components.join(' < ') : ctx.tag;
    const sourceLine = ctx.debug_source?.fileName
        ? `\nSource: ${ctx.debug_source.fileName}${ctx.debug_source.lineNumber ? `:${ctx.debug_source.lineNumber}` : ''}`
        : '';
    const textPart = ctx.text ? `\nText: "${ctx.text}"` : '';

    return `<${ctx.tag}> (${compChain})\nSelector: ${ctx.selector}${textPart}${sourceLine}`;
}
