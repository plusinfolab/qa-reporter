/**
 * Non-blocking, timeout-guarded element WebP/JPEG & viewport screenshot helpers.
 * Uses idle scheduling and scale=1 so high-DPI pages capture smoothly without freezing the UI.
 */
const CAPTURE_TIMEOUT_MS = 3500;
const ELEMENT_CAPTURE_TIMEOUT_MS = 2400;

const IGNORED_TAGS = new Set(['SCRIPT', 'NOSCRIPT', 'IFRAME', 'VIDEO', 'AUDIO']);

function shouldIncludeScreenshotNode(node: Node): boolean {
    if (node instanceof Element) {
        if (node.closest('[data-qa-reporter-ignore="true"]')) {
            return false;
        }
        if (IGNORED_TAGS.has(node.tagName)) {
            return false;
        }
        if (
            node.tagName === 'LINK' &&
            node.getAttribute('rel') === 'stylesheet' &&
            /fonts\.googleapis|cdnfonts|use\.typekit/i.test(node.getAttribute('href') || '')
        ) {
            return false;
        }
    }
    return true;
}

function resolveOpaqueBackground(element: Element): string {
    let cur: Element | null = element;
    while (cur) {
        const bg = window.getComputedStyle(cur).backgroundColor;
        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            return bg;
        }
        cur = cur.parentElement;
    }
    return '#ffffff';
}

function scheduleIdleTask(): Promise<void> {
    return new Promise((resolve) => {
        const win = window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        };
        if (typeof win.requestIdleCallback === 'function') {
            win.requestIdleCallback(() => resolve(), { timeout: 120 });
        } else {
            window.setTimeout(() => resolve(), 24);
        }
    });
}

export async function captureElementScreenshot(element: Element): Promise<string | null> {
    if (typeof window === 'undefined' || !document.contains(element)) {
        return null;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) {
        return null;
    }

    // Skip capturing full-page giant wrappers as a component crop.
    if (rect.width > window.innerWidth * 1.15 && rect.height > window.innerHeight * 1.5) {
        return null;
    }

    await scheduleIdleTask();
    if (!document.contains(element)) {
        return null;
    }

    try {
        const { domToWebp, domToJpeg } = await import('modern-screenshot');
        const options = {
            scale: 1,
            quality: 0.85,
            timeout: 2000,
            height: Math.ceil(rect.height + 6),
            backgroundColor: resolveOpaqueBackground(element),
            fetch: {
                requestInit: {
                    cache: 'force-cache' as RequestCache,
                },
            },
            filter: shouldIncludeScreenshotNode,
        };

        const capturePromise = domToWebp(element, options).catch(() => domToJpeg(element, options));
        const timeoutPromise = new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), ELEMENT_CAPTURE_TIMEOUT_MS);
        });

        const dataUrl = await Promise.race([capturePromise, timeoutPromise]);
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
            return dataUrl;
        }

        const jpegFallback = await Promise.race([domToJpeg(element, options), timeoutPromise]);
        return typeof jpegFallback === 'string' && jpegFallback.startsWith('data:image/') ? jpegFallback : null;
    } catch {
        return null;
    }
}

export async function captureViewportPng(): Promise<string | null> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return null;
    }

    try {
        const { domToJpeg } = await import('modern-screenshot');
        const target = document.body || document.documentElement;

        const capturePromise = domToJpeg(target, {
            scale: 1,
            quality: 0.84,
            timeout: 2800,
            width: window.innerWidth,
            height: window.innerHeight,
            backgroundColor: resolveOpaqueBackground(target),
            style: {
                transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`,
            },
            fetch: {
                requestInit: {
                    cache: 'force-cache',
                },
            },
            filter: shouldIncludeScreenshotNode,
        });

        const timeoutPromise = new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), CAPTURE_TIMEOUT_MS);
        });

        const dataUrl = await Promise.race([capturePromise, timeoutPromise]);

        return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : null;
    } catch (error) {
        console.warn('[QA Reporter] Screenshot capture fallback triggered:', error);
        return null;
    }
}

export function readImageFileAsDataUrl(file: File): Promise<string | null> {
    return new Promise((resolve) => {
        if (!file.type.startsWith('image/')) {
            resolve(null);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
}
