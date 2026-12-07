/**
 * Captures the current visible DOM cleanly using modern-screenshot (loaded lazily
 * only in active dev/staging QA sessions) and reads pasted/uploaded image files.
 */
export async function captureViewportPng(): Promise<string | null> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return null;
    }

    try {
        const { domToPng } = await import('modern-screenshot');
        const target = document.documentElement;
        const scale = Math.min(window.devicePixelRatio || 1, 1.5);

        const dataUrl = await domToPng(target, {
            scale,
            quality: 0.92,
            width: window.innerWidth,
            height: window.innerHeight,
            style: {
                transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`,
            },
            filter: (node) => {
                if (node instanceof Element) {
                    if (node.closest('[data-qa-reporter-ignore="true"]')) {
                        return false;
                    }
                }
                return true;
            },
        });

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
