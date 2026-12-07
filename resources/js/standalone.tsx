import React from 'react';
import { createRoot } from 'react-dom/client';
import './standalone.css';
import QaReporterHost from './QaReporterHost';
import { installQaTelemetry, type QaReporterConfig } from './telemetry';

function mountStandaloneQaReporter(): void {
    const mountEl = document.getElementById('qa-reporter-standalone-root');
    if (!mountEl) {
        return;
    }

    const rawConfig = mountEl.getAttribute('data-qa-config');
    if (!rawConfig) {
        return;
    }

    let parsed: (QaReporterConfig & { pageStatus?: number }) | null = null;
    try {
        parsed = JSON.parse(rawConfig) as QaReporterConfig & { pageStatus?: number };
    } catch {
        return;
    }

    if (!parsed?.enabled) {
        return;
    }

    installQaTelemetry();

    const httpStatusLabel = parsed.pageStatus && parsed.pageStatus >= 400
        ? `http/error-${parsed.pageStatus}`
        : `blade:${window.location.pathname}`;

    createRoot(mountEl).render(
        <QaReporterHost
            config={parsed}
            currentComponent={httpStatusLabel}
            pageProps={{
                standalone: true,
                http_status: parsed.pageStatus ?? 200,
                document_title: document.title || null,
            }}
        />,
    );
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountStandaloneQaReporter, { once: true });
} else {
    mountStandaloneQaReporter();
}
