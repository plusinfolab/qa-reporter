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
    qa_file?: string | null;
    control_state?: {
        disabled?: boolean;
        validation_message?: string | null;
        form_invalid_fields?: string[];
    } | null;
    layout?: {
        viewport: string;
        quadrant: string;
        parent_display?: string;
        parent_flex_dir?: string;
        parent_justify?: string;
        parent_gap?: string;
        parent_bounds?: { x: number; y: number; width: number; height: number };
        css?: { height?: string; border_radius?: string; font_size?: string; display?: string };
    } | null;
}

export interface HoverPeekInfo {
    componentName: string | null;
    tag: string;
    shortSelector: string;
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

const HOVER_CACHE = new WeakMap<Element, HoverPeekInfo>();

const SKIPPED_COMPONENT_NAMES = new Set([
    'App',
    'Inertia',
    'Fragment',
    'Suspense',
    'Context.Provider',
    'Provider',
    'SlotClone',
    'Primitive.div',
    'Primitive.button',
    'Primitive.span',
]);

const SVG_LEAF_TAGS = new Set([
    'path',
    'circle',
    'rect',
    'polygon',
    'polyline',
    'line',
    'ellipse',
    'g',
    'defs',
    'use',
    'stop',
    'lineargradient',
    'radialgradient',
]);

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
        const obj = candidate as {
            displayName?: string;
            render?: { displayName?: string; name?: string };
            type?: { displayName?: string; name?: string };
        };
        return (
            obj.displayName ||
            obj.render?.displayName ||
            obj.render?.name ||
            obj.type?.displayName ||
            obj.type?.name ||
            null
        );
    }

    return null;
}

function isUsefulComponentName(name: string | null): name is string {
    if (!name || SKIPPED_COMPONENT_NAMES.has(name)) {
        return false;
    }
    return name.length > 1;
}

function readDataQaSourceAttribute(element: Element): PickedElementContext['debug_source'] {
    const tagged = element.closest('[data-qa-file]');
    const raw = tagged?.getAttribute('data-qa-file');
    if (!raw) {
        return null;
    }

    const lastColon = raw.lastIndexOf(':');
    if (lastColon > 0 && /^\d+$/.test(raw.slice(lastColon + 1))) {
        return {
            fileName: raw.slice(0, lastColon),
            lineNumber: Number(raw.slice(lastColon + 1)),
        };
    }

    return { fileName: raw };
}

function extractReactMetadata(
    element: Element,
    maxComponents = 6,
    maxHops = 32,
): {
    components: string[];
    debugSource: PickedElementContext['debug_source'];
} {
    let fiber = findReactFiber(element);
    const components: string[] = [];
    let debugSource: PickedElementContext['debug_source'] = readDataQaSourceAttribute(element);
    let steps = 0;

    while (fiber && steps < maxHops) {
        if (!debugSource && fiber._debugSource) {
            debugSource = {
                fileName: fiber._debugSource.fileName,
                lineNumber: fiber._debugSource.lineNumber,
                columnNumber: fiber._debugSource.columnNumber,
            };
        }

        const name = resolveFiberName(fiber);
        if (isUsefulComponentName(name) && !components.includes(name)) {
            components.push(name);
            if (components.length >= maxComponents) {
                break;
            }
        }

        fiber = fiber.return || null;
        steps++;
    }

    return { components, debugSource };
}

/**
 * Normalizes SVG sub-shapes (path/circle/rect) to their owning <svg> or interactive control
 * so small icon paths don't hijack hover targeting.
 */
export function normalizeHoverTarget(element: Element): Element {
    const tag = element.tagName.toLowerCase();
    if (SVG_LEAF_TAGS.has(tag)) {
        const svg = element.closest('svg');
        if (svg && !svg.closest('[data-qa-reporter-ignore="true"]')) {
            const interactiveParent = svg.closest('button, a, [role="button"]');
            return interactiveParent && !interactiveParent.closest('[data-qa-reporter-ignore="true"]')
                ? interactiveParent
                : svg;
        }
    }
    return element;
}

/**
 * Fast, WeakMap-cached metadata lookup designed for 60fps mousemove overlay updates.
 * Avoids reading textContent or walking deep CSS selectors during hover.
 */
export function peekElementHoverMeta(element: Element): HoverPeekInfo {
    const cached = HOVER_CACHE.get(element);
    if (cached) {
        return cached;
    }

    const tag = element.tagName.toLowerCase();
    const { components } = extractReactMetadata(element, 1, 16);
    let shortSelector = tag;

    if (element.id) {
        shortSelector = `${tag}#${element.id}`;
    } else {
        const slot = element.getAttribute('data-testid') || element.getAttribute('data-slot');
        if (slot) {
            shortSelector = `${tag}[${slot}]`;
        } else {
            const cls = Array.from(element.classList)
                .filter((c) => c && !c.includes(':') && !c.includes('[') && c.length < 28)
                .slice(0, 2);
            if (cls.length > 0) {
                shortSelector = `${tag}.${cls.join('.')}`;
            }
        }
    }

    const meta: HoverPeekInfo = {
        componentName: components[0] ?? null,
        tag,
        shortSelector,
    };

    HOVER_CACHE.set(element, meta);
    return meta;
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
    const { components, debugSource } = extractReactMetadata(element, 6, 40);
    const isSmallNode = element.childElementCount <= 8;
    const rawText = isSmallNode ? (element.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const qaFileAttr = element.closest('[data-qa-file]')?.getAttribute('data-qa-file') || null;

    let controlState: PickedElementContext['control_state'] = null;
    const isControl =
        element instanceof HTMLButtonElement ||
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement;
    const nearestForm = element.closest('form');
    const invalidFields = nearestForm
        ? Array.from(nearestForm.querySelectorAll(':invalid'))
              .slice(0, 5)
              .map((el) => el.getAttribute('name') || el.id || el.tagName.toLowerCase())
        : [];
    const isDisabled = (element as HTMLButtonElement).disabled === true || element.getAttribute('aria-disabled') === 'true';
    const validationMsg =
        element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
            ? element.validationMessage || null
            : null;

    if ((isControl && (isDisabled || validationMsg)) || invalidFields.length > 0) {
        controlState = {
            ...(isDisabled ? { disabled: true } : {}),
            ...(validationMsg ? { validation_message: validationMsg.slice(0, 140) } : {}),
            ...(invalidFields.length > 0 ? { form_invalid_fields: invalidFields } : {}),
        };
    }

    let layout: PickedElementContext['layout'] = null;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
        const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const vZone = centerY < vh * 0.25 ? 'top' : centerY > vh * 0.75 ? 'bottom' : 'mid';
        const hZone = centerX < vw * 0.35 ? 'left' : centerX > vw * 0.65 ? 'right' : 'center';

        const elStyle = window.getComputedStyle(element);
        const parent = element.parentElement;
        const parentRect = parent ? parent.getBoundingClientRect() : null;
        const parentStyle = parent ? window.getComputedStyle(parent) : null;

        layout = {
            viewport: `${vw}x${vh}`,
            quadrant: `${vZone}-${hZone}`,
            ...(parentStyle
                ? {
                      parent_display: parentStyle.display,
                      ...(parentStyle.display.includes('flex')
                          ? {
                                parent_flex_dir: parentStyle.flexDirection,
                                parent_justify: parentStyle.justifyContent,
                            }
                          : {}),
                      ...(parentStyle.gap && parentStyle.gap !== 'normal' && parentStyle.gap !== '0px'
                          ? { parent_gap: parentStyle.gap }
                          : {}),
                  }
                : {}),
            ...(parentRect
                ? {
                      parent_bounds: {
                          x: Math.round(parentRect.left),
                          y: Math.round(parentRect.top),
                          width: Math.round(parentRect.width),
                          height: Math.round(parentRect.height),
                      },
                  }
                : {}),
            css: {
                height: `${Math.round(rect.height)}px`,
                ...(elStyle.borderRadius && elStyle.borderRadius !== '0px' ? { border_radius: elStyle.borderRadius } : {}),
                ...(elStyle.fontSize ? { font_size: elStyle.fontSize } : {}),
                ...(elStyle.display ? { display: elStyle.display } : {}),
            },
        };
    }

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
        qa_file: qaFileAttr,
        ...(layout ? { layout } : {}),
        ...(controlState ? { control_state: controlState } : {}),
    };
}

export function formatReactGrabSnippet(ctx: PickedElementContext): string {
    const compChain = ctx.react_components.length > 0 ? ctx.react_components.join(' < ') : ctx.tag;
    const sourceLine = ctx.debug_source?.fileName
        ? `\nSource: ${ctx.debug_source.fileName}${ctx.debug_source.lineNumber ? `:${ctx.debug_source.lineNumber}` : ''}`
        : '';
    const layoutLine = ctx.layout
        ? `\nLayout: ${ctx.layout.quadrant} of ${ctx.layout.viewport}${ctx.layout.parent_display ? ` | parent=${ctx.layout.parent_display}${ctx.layout.parent_justify ? `(${ctx.layout.parent_justify})` : ''}` : ''}${ctx.layout.css?.border_radius ? ` | r=${ctx.layout.css.border_radius}` : ''}`
        : '';
    const textPart = ctx.text ? `\nText: "${ctx.text}"` : '';

    return `<${ctx.tag}> (${compChain}) [${ctx.bounds.width}×${ctx.bounds.height}]\nSelector: ${ctx.selector}${textPart}${layoutLine}${sourceLine}`;
}
