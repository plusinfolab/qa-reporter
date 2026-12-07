import { formatReactGrabSnippet, type PickedElementContext } from './element-inspector';
import { getCapturedConsoleErrors, getFailedNetworkCalls } from './telemetry';

export type AnnotationTool = 'arrow' | 'rect' | 'text' | 'redact' | 'pen';
export type AnnotationColor = '#ef4444' | '#f59e0b' | '#2563eb' | '#10b981';

export const GUEST_STORAGE_KEY = 'qa_reporter_guest_identity';
export const QA_DRAFT_STORAGE_KEY = 'qa_reporter_comment_draft_v1';

export type PickedTargetItem = PickedElementContext & {
    uid?: string;
    note?: string;
    screenshot_data_url?: string | null;
    is_draft?: boolean;
    page_path?: string;
};

export interface StoredQaDraft {
    pathname: string;
    title: string;
    description: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    selectedErrorItems: string[];
    wasPicking: boolean;
    targets: PickedTargetItem[];
    updatedAt: number;
}

export interface QaErrorChip {
    baseKey: string;
    label: string;
    isBackground: boolean;
}

export interface MyReportSummary {
    id: number;
    reference: string;
    title: string;
    status: string;
    severity: string;
    resolution_notes?: string | null;
    resolved_by?: string | null;
    created_at?: string | null;
}

export interface SubmittedReceiptState {
    id: number;
    reference: string;
    prompt: string | null;
}

export function hasDraftCommentsOrText(targets: PickedTargetItem[], titleVal: string, descVal: string): boolean {
    return (
        targets.some((t) => Boolean(t.note && t.note.trim())) ||
        titleVal.trim().length > 0 ||
        descVal.trim().length > 0
    );
}

export function getStoredGuestIdentity(): { name: string; email: string } {
    try {
        const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
        if (!raw) {
            return { name: '', email: '' };
        }
        const parsed = JSON.parse(raw) as { name?: string; email?: string };
        return {
            name: typeof parsed.name === 'string' ? parsed.name : '',
            email: typeof parsed.email === 'string' ? parsed.email : '',
        };
    } catch {
        return { name: '', email: '' };
    }
}

export function csrfTokenFromDom(): string {
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

export function guessEditorFileFromComponent(component?: string): string | null {
    if (!component) {
        return null;
    }
    if (component.startsWith('http/') || component.startsWith('blade:')) {
        return 'resources/views/errors/shared.blade.php (or Blade template)';
    }
    if (component.startsWith('qa-reporter/')) {
        return `packages/qa-reporter/resources/js/Qa${component.slice('qa-reporter/'.length)}.tsx`;
    }
    return `resources/js/pages/${component}.tsx`;
}

export function buildQuickAgentPrompt(params: {
    reference: string;
    title: string;
    description: string;
    severity: string;
    url: string;
    component?: string;
    targets: PickedTargetItem[];
    selectedErrors: string[];
}): string {
    const editorFile = guessEditorFileFromComponent(params.component);
    const lines = [
        `# ${params.reference}: ${params.title}`,
        `- Severity: ${params.severity} | URL: ${params.url}`,
    ];
    if (editorFile) {
        lines.push(`- Editor Page File: ${editorFile}`);
    }
    if (params.description.trim()) {
        lines.push('', '## Description', params.description.trim());
    }
    if (params.targets.length > 0) {
        lines.push('', `## Selected Targets (${params.targets.length})`);
        params.targets.forEach((t, idx) => {
            lines.push(`### Target #${idx + 1}${t.note ? ` — ${t.note}` : ''}`);
            lines.push('```text', formatReactGrabSnippet(t), '```');
        });
    }
    if (params.selectedErrors.length > 0) {
        lines.push('', '## Attached Errors');
        params.selectedErrors.forEach((errLine) => lines.push(`- ${errLine}`));
    }
    const actionableCalls = getFailedNetworkCalls(false);
    if (actionableCalls.length > 0) {
        lines.push('', '## Failed API Calls', '```json', JSON.stringify(actionableCalls.slice(-8), null, 2), '```');
    }
    const actionableErrors = getCapturedConsoleErrors(false);
    if (actionableErrors.length > 0) {
        lines.push('', '## Console Errors', '```json', JSON.stringify(actionableErrors.slice(-6), null, 2), '```');
    }
    lines.push('', `> Run \`php artisan qa:show ${params.reference}\` or inspect via QA Reporter MCP for exact file lines & backend trace.`);
    return lines.join('\n');
}

export function drawCanvasArrow(
    ctx: CanvasRenderingContext2D,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    lineWidth: number,
): void {
    const headLength = Math.max(16, lineWidth * 4.5);
    const angle = Math.atan2(toY - fromY, toX - fromX);
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLength * Math.cos(angle - Math.PI / 6), toY - headLength * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLength * Math.cos(angle + Math.PI / 6), toY - headLength * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
}

export function drawCanvasCalloutText(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    color: string,
    canvasWidth: number,
): void {
    const fontSize = Math.max(15, Math.round(canvasWidth / 72));
    ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = 12;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + 14;
    const clampedX = Math.max(8, Math.min(x, canvasWidth - boxW - 8));
    const clampedY = Math.max(boxH + 8, y);

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(clampedX, clampedY - boxH, boxW, boxH, 8);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, clampedX + padX, clampedY - boxH / 2);
}

export function applyRedactBlock(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
): void {
    if (w < 4 || h < 4) {
        return;
    }
    const block = 14;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#1e293b';
    for (let px = x; px < x + w; px += block * 2) {
        for (let py = y; py < y + h; py += block * 2) {
            ctx.fillRect(px, py, Math.min(block, x + w - px), Math.min(block, y + h - py));
        }
    }
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
}
