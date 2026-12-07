import React from 'react';
import { createRoot } from 'react-dom/client';
import './console-standalone.css';
import QaTriageConsole from './QaTriageConsole';

function mountStandaloneConsole(): void {
    const mountEl = document.getElementById('qa-triage-console-root');
    const propsEl = document.getElementById('qa-triage-props');
    if (!mountEl || !propsEl?.textContent) {
        return;
    }

    try {
        const props = JSON.parse(propsEl.textContent) as React.ComponentProps<typeof QaTriageConsole>;
        createRoot(mountEl).render(<QaTriageConsole {...props} />);
    } catch {
        // Leave mount empty if payload fails to parse.
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountStandaloneConsole, { once: true });
} else {
    mountStandaloneConsole();
}
