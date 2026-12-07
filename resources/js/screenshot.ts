/**
 * Non-blocking, timeout-guarded viewport screenshot capture + clipboard/screen-tab helpers.
 * Uses JPEG scale=1 by default so high-DPI pages capture in <500ms without freezing the tab
 * or hitting large POST payload limits.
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

export async function captureElementScreenshot(element: Element): Promise<string | null> {
    if (typeof window === 'undefined' || !document.contains(element)) {
        return null;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) {
        return null;
    }

    // If the user selected a huge page-wide wrapper (> 92% of viewport), skip cropping it as a component.
    if (rect.width > window.innerWidth * 1.15 && rect.height > window.innerHeight * 1.5) {
        return null;
    }

    try {
        const { domToJpeg } = await import('modern-screenshot');
        const capturePromise = domToJpeg(element, {
            scale: 1,
            quality: 0.88,
            timeout: 2000,
            height: Math.ceil(rect.height + 6),
            backgroundColor: resolveOpaqueBackground(element),
            fetch: {
                requestInit: {
                    cache: 'force-cache',
                },
            },
            filter: shouldIncludeScreenshotNode,
        });

        const timeoutPromise = new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), ELEMENT_CAPTURE_TIMEOUT_MS);
        });

        const dataUrl = await Promise.race([capturePromise, timeoutPromise]);
        return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : null;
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

export async function captureBrowserTabFrame(): Promise<string | null> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
        return null;
    }

    try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
        });

        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        await video.play();

        await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));

        const canvas = document.createElement('canvas');
        canvas.width = Math.min(video.videoWidth || window.innerWidth, 1920);
        canvas.height = Math.round(
            canvas.width * ((video.videoHeight || window.innerHeight) / (video.videoWidth || window.innerWidth)),
        );

        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);

        stream.getTracks().forEach((t) => t.stop());

        return canvas.toDataURL('image/jpeg', 0.86);
    } catch {
        return null;
    }
}

export interface TabRecorderHandle {
    stop: () => Promise<string | null>;
    cancel: () => void;
}

export async function startTabVideoRecording(): Promise<TabRecorderHandle | null> {
    if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getDisplayMedia ||
        typeof MediaRecorder === 'undefined'
    ) {
        return null;
    }

    try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 24, max: 30 } },
            audio: false,
        });

        const chunks: BlobPart[] = [];
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
            ? 'video/webm;codecs=vp9'
            : MediaRecorder.isTypeSupported('video/webm')
              ? 'video/webm'
              : '';

        const recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 900_000 }) : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
                chunks.push(ev.data);
            }
        };

        recorder.start(500);

        const cleanupTracks = () => {
            stream.getTracks().forEach((t) => t.stop());
        };

        const stop = (): Promise<string | null> =>
            new Promise((resolve) => {
                if (recorder.state === 'inactive') {
                    cleanupTracks();
                    resolve(null);
                    return;
                }

                recorder.onstop = () => {
                    cleanupTracks();
                    const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
                    if (blob.size > 11 * 1024 * 1024) {
                        resolve(null);
                        return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
                    reader.onerror = () => resolve(null);
                    reader.readAsDataURL(blob);
                };

                recorder.stop();
            });

        const cancel = () => {
            try {
                if (recorder.state !== 'inactive') {
                    recorder.stop();
                }
            } finally {
                cleanupTracks();
            }
        };

        return { stop, cancel };
    } catch {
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
