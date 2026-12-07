# skillbloomer/qa-reporter

Zero-config, self-hosted visual QA, error telemetry, source location resolution, and AI-agent triage (`/_qa`, Artisan CLI, and Laravel MCP) for Laravel applications.

Works out of the box on **any Laravel stack** (Blade, Livewire, Vue, or Inertia/React) with prebuilt standalone assets—no host Vite or `inertia.tsx` edits required.

## Install in Another Laravel Project (e.g., Sanchara)

### 1. Add the package via Composer

**Option A — Path repository (local workspace):**

```json
{
    "repositories": [
        {
            "type": "path",
            "url": "../skillbloomer/packages/qa-reporter"
        }
    ]
}
```

**Option B — Git repository (GitHub / split subtree):**

```json
{
    "repositories": [
        {
            "type": "vcs",
            "url": "https://github.com/plusinfolab/qa-reporter"
        }
    ]
}
```

Then install:

```bash
composer require skillbloomer/qa-reporter
```

### 2. Migrate & configure

```bash
php artisan qa:install --migrate --write-env --mcp
php artisan qa:doctor
```

Optional: publish config or prebuilt static assets:

```bash
php artisan vendor:publish --tag=qa-reporter-config
php artisan vendor:publish --tag=qa-reporter-assets
```

### 3. Staging Environment Variables

```env
QA_REPORTER_ENVIRONMENTS=local,staging
QA_REPORTER_PUBLIC_SUBMISSION=true
QA_REPORTER_TRIAGE_PASSCODE=your-team-passcode
QA_REPORTER_API_TOKEN=your-mcp-bearer-token
QA_REPORTER_EDITOR=vscode # or cursor, phpstorm, zed
```

Visit `/_qa` to open the QA Triage Console, or use any page in your app (including 404/500 pages) to see the floating QA Reporter chip.

## AI Agent Workflow (CLI & MCP)

```bash
php artisan qa:list
php artisan qa:prompt QA-0001
php artisan qa:resolve QA-0001 --commit=abc1234 --notes="Fixed validation check"
```

When `laravel/mcp` is installed, `.mcp.json` exposes `qa-reporter` tools (`list_qa_issues`, `search_qa_by_file`, `get_qa_issue`, `claim_qa_issue`, `comment_qa_issue`, `resolve_qa_issue`, `qa_stats`).
