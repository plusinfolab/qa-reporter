import React from 'react';
import { createRoot } from 'react-dom/client';
import './console-standalone.css';
import QaTriageLogin from './QaTriageLogin';

function mountStandaloneLogin(): void {
    const mountEl = document.getElementById('qa-triage-login-root');
    const propsEl = document.getElementById('qa-triage-login-props');
    if (!mountEl || !propsEl?.textContent) {
        return;
    }

    try {
        const props = JSON.parse(propsEl.textContent) as React.ComponentProps<typeof QaTriageLogin>;
        createRoot(mountEl).render(<QaTriageLogin {...props} />);
    } catch {
        // Leave mount empty if payload fails to parse.
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountStandaloneLogin, { once: true });
} else {
    mountStandaloneLogin();
}
