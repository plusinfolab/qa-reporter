# plusinfolab/qa-reporter

**Zero-config, self-hosted visual QA & AI-agent triage reporter for Laravel.** Built by [PlusInfoLab](https://github.com/plusinfolab).

Turn staging bug reports from *"this button is broken"* into **pixel crops, DOM/CSS layout context, React Fiber component trees, resolved file/line code locations, correlated SQL/Laravel error traces, and live MCP tickets** your IDE agent can inspect, claim, fix, resolve, and reopen automatically.

Works out of the box on **any Laravel 11 / 12 / 13 stack** — Blade, Livewire, Vue, or Inertia/React — with prebuilt Shadow DOM assets (no Tailwind conflicts, no host Vite changes required).

---

## Why Teams Use `plusinfolab/qa-reporter`

| Problem | How QA Reporter Solves It |
| :--- | :--- |
| **"This button / card looks off"** (no context) | Testers **pin 1 or multiple exact UI elements** right on the live page with notes and WebP/JPEG element crops + viewport/flex CSS layout coordinates (survives minified production builds). |
| **Sensitive logs leaking to guests** | Any visitor on staging can submit bug reports cleanly; **the `/_qa` triage board, screenshots, SQL traces, server logs, and copyable AI prompts stay locked** behind developer auth/passcode. |
| **Bloated reports on simple UI typos** | **Smart `Logs: OFF / ON / Auto-ON` capture** keeps clean UI bugs lightweight (`OFF`), while automatically turning `ON` whenever same-origin API errors (`>= 400`), JS exceptions, or invalid/disabled controls happen. |
| **Back-and-forth guessing which file broke** | Automatically maps URLs, Laravel controllers/methods, Inertia pages, React components, and `data-qa-file` tags to **clickable VS Code / Cursor / PhpStorm / Zed `file:line` links** and snippets. |
| **Manual ticket handoffs to AI agents** | Exposes **Artisan CLI** + **Local & Remote HTTP MCP (`/_qa/mcp`)** so agents (Antigravity, Cursor, Claude, Copilot) pull screenshots + code context directly from staging, stamp branch/commit/PR, and resolve or reopen issues. |

---

## Real-World Use Cases

1. **Staging / UAT Bug Bash with Clients & QA Testers**
   Enable `QA_REPORTER_PUBLIC_SUBMISSION=true` on staging. Testers click the floating **`Report Issue`** pill on any page, pin the exact elements (`+ Pin`), add notes or annotate screenshots, and submit. They only see their own **`My Reports`** status drawer (`Verify` / `Reopen`), never internal stack traces or other users' tickets.
2. **Remote Staging → Local IDE Agent Fix Loop**
   Configure `QA_REPORTER_API_TOKEN` on staging and point your local MCP client at `https://staging.example.com/_qa/mcp`. Your local AI agent lists open bugs, downloads inline crops/screenshots, fixes the bug in your local branch, and stamps `resolved_by`, `resolution_branch`, `resolution_commit`, and `resolution_pr` directly back onto staging.
3. **Production Safety First (Fail-Closed)**
   All `/_qa` routes, widget injection, and telemetry collectors automatically abort `404` and detach in `production` unless `QA_REPORTER_ALLOW_PRODUCTION=true` is explicitly configured.

---

## Quick Installation

```bash
composer require plusinfolab/qa-reporter
```

Run the installer, migrate the tables, generate credentials, and inspect readiness:

```bash
php artisan qa:install --migrate --write-env --mcp
php artisan qa:doctor
```

> **Note:** `qa:install` uses the package's prebuilt Shadow DOM assets (`ui_driver = auto`) automatically — no changes to your app's Tailwind config or Vite build are required.
> If you use Inertia/React and prefer compiling the package JSX inside your host Vite bundle, run `php artisan qa:install --vite` to view the optional alias snippet.

---

## Configuration & `.env` Reference

Publish the config file if you want to customize defaults:

```bash
php artisan vendor:publish --tag=qa-reporter-config
```

Key environment variables:

```env
# Environments where QA Reporter is active (hard-disabled in production by default)
QA_REPORTER_ENABLED=true
QA_REPORTER_ENVIRONMENTS=local,staging
QA_REPORTER_ALLOW_PRODUCTION=false

# Route & IDE deep-link protocol (vscode | cursor | phpstorm | zed)
QA_REPORTER_PREFIX=_qa
QA_REPORTER_EDITOR=vscode

# Submission & Triage Authentication
QA_REPORTER_PUBLIC_SUBMISSION=true     # Allow any visitor on staging to submit bug reports
QA_REPORTER_ALLOW_LOCAL_TRIAGE=true    # Auto-unlock /_qa in APP_ENV=local
QA_REPORTER_TRIAGE_PASSCODE=qa-secret  # Team passcode for /_qa/login
QA_REPORTER_API_TOKEN=qat_...          # Bearer token for remote HTTP MCP & API scripts
QA_REPORTER_TRIAGE_GUARDS=admin        # Comma-separated Laravel auth guards allowed into /_qa
QA_REPORTER_TRIAGE_EMAILS=             # Optional email allowlist

# Retention, Dedup & Opt-In Watchdog
QA_REPORTER_PRUNE_DAYS=30
QA_REPORTER_AUTO_PRUNE=true
QA_REPORTER_DEDUP_MINUTES=0
QA_REPORTER_WATCHDOG=false
QA_REPORTER_WEBHOOK_URL=
```

You can also adjust editor, retention days, deduplication window, SQL telemetry, and Watchdog settings live inside `/_qa` under **Setup & Settings**.

---

## Using the Floating Widget & `/_qa` Triage Console

1. **Floating Pill (`Alt+Shift+Q` or click bottom-right `Report Issue`)**:
   - **Pick & Annotate**: Hover any element (automatically skips Shadow DOM UI & SVG sub-paths), click to drop numbered pins (**Pin #1, #2...**), attach notes per pin, or capture & annotate a viewport screenshot (arrows, boxes, text, privacy redaction).
   - **Smart `Logs` Toggle**: Starts `OFF` for clean UI reports; auto-flips to `Logs: Auto-ON` when an HTTP `>= 400` API error, JS exception, or invalid/disabled control is detected. Anyone testing a subtle data bug can flip it `ON` manually with one click.
   - **Draft Auto-Save**: Navigating between pages never loses your pins or notes.
2. **Developer Console (`/_qa`)**:
   - **Overview & Pins**: Unified pin cards with crop preview (click to zoom), viewport quadrant + parent CSS layout pill, one-click `Copy Selector`, `Open IDE`, expandable source snippet, and deduplicated full-page screenshot (shown only when distinct from Pin #1).
   - **Code Files, Network & Console, Logs & SQL, Props & Audit**: Correlated request SQL count, N+1 detection, Watchdog alerts, redacted page props, and full audit timeline (`reported` → `claimed` → `resolved` → `reopened` → `verified`).

---

## AI-Agent Workflow: Artisan CLI, MCP & Bearer API

### Option A — Artisan CLI (Local / SSH)

```bash
php artisan qa:list --status=open --severity=high
php artisan qa:list --status=resolved --resolved-after=today
php artisan qa:show QA-0005
php artisan qa:prompt QA-0005
php artisan qa:resolve QA-0005 --git --pr="PR #2270" --note="Fixed flex alignment in header"
php artisan qa:prune --days=30
```

### Option B — Local MCP Server (`.mcp.json`)

When `laravel/mcp` is installed (`php artisan qa:install --mcp` adds this automatically):

```json
{
  "mcpServers": {
    "qa-reporter": {
      "command": "php",
      "args": ["artisan", "mcp:start", "qa-reporter"]
    }
  }
}
```

Available MCP tools:
- `qa_stats` — open queue counts, severity breakdown, and component hotspots
- `list_qa_issues` — filter by `status`, `severity`, `component`, `assigned_to`, `resolved_by`, `resolved_after` (`today` / `24h` / `7d`), or `search`
- `search_qa_by_file` — find open reports matching a component or filename fragment
- `get_qa_issue` — returns the compact Markdown packet, resolved file/line paths, logs, **plus inline multimodal screenshots & pin crops**
- `claim_qa_issue` — mark `in_progress`, stamp `assigned_to`, `started_by`, `started_at`, and `branch`
- `comment_qa_issue` — append root-cause notes or progress updates
- `resolve_qa_issue` — stamp `resolved` / `verified` / `wont_fix` with `resolved_by`, `resolution_branch`, `resolution_commit`, `resolution_pr`, and `resolution_notes`
- `reopen_qa_issue` — reopen closed tickets back to `open` / `in_progress`, increment `reopened_count`, and preserve prior fix metadata in `qa_issue_events`

### Option C — Remote HTTP MCP & Bearer API (`/_qa/mcp`)

Set `QA_REPORTER_API_TOKEN` on staging to access both Streamable HTTP MCP and CSRF-free REST endpoints remotely:

```bash
# Streamable HTTP MCP
POST https://staging.example.com/_qa/mcp
Authorization: Bearer qat_...

# REST API (Bearer auth)
GET   /_qa/api/stats
GET   /_qa/api/reports?status=open
GET   /_qa/api/reports/{id}
PATCH /_qa/api/reports/{id}
POST  /_qa/api/reports/{id}/comment
POST  /_qa/api/reports/{id}/reopen
GET   /_qa/reports/{id}/prompt
```

---

## Security & Redaction

- Built-in `PayloadRedactor` scrubs passwords, bearer tokens, authorization headers, cookies, OTPs, Razorpay/Stripe secrets, and nested sensitive JSON keys before persistence.
- Triage views, uploaded screenshots, component crops, video clips, logs, and `/_qa/mcp` require passing `EnsureQaTriageAccess` (guard role, email allowlist, passcode session cookie, or Bearer `QA_REPORTER_API_TOKEN`).

## License

MIT License — © 2026 [PlusInfoLab](https://github.com/plusinfolab).
