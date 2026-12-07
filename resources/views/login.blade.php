<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>QA Reporter · Access Gate</title>
    <style>
        * { box-sizing: border-box; }
        body {
            margin: 0;
            min-height: 100vh;
            font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            background: #09090b;
            color: #f4f4f5;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .card {
            width: 100%;
            max-width: 420px;
            background: #18181b;
            border: 1px solid #27272a;
            border-radius: 16px;
            padding: 28px;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
        }
        h1 { margin: 0 0 6px; font-size: 18px; }
        p { margin: 0 0 18px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
        label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; color: #e4e4e7; }
        input {
            width: 100%;
            padding: 10px 12px;
            border-radius: 10px;
            border: 1px solid #3f3f46;
            background: #09090b;
            color: #f4f4f5;
            font-size: 13px;
            margin-bottom: 14px;
        }
        button {
            width: 100%;
            padding: 10px 14px;
            border-radius: 10px;
            border: none;
            background: #fafafa;
            color: #09090b;
            font-size: 13px;
            font-weight: 700;
            cursor: pointer;
        }
        .error {
            background: rgba(244, 63, 94, 0.12);
            border: 1px solid rgba(244, 63, 94, 0.35);
            color: #fda4af;
            border-radius: 10px;
            padding: 10px 12px;
            font-size: 12px;
            margin-bottom: 14px;
        }
        .note {
            margin-top: 16px;
            padding-top: 14px;
            border-top: 1px solid #27272a;
            font-size: 12px;
            color: #71717a;
            line-height: 1.5;
        }
        code { color: #e4e4e7; background: #27272a; padding: 1px 5px; border-radius: 5px; }
    </style>
</head>
<body>
    <div class="card">
        <h1>QA Triage Console</h1>
        <p>Staging diagnostic inbox and agent handoff tools are locked by the QA Reporter access gate.</p>

        @if ($errors->any())
            <div class="error">{{ $errors->first() }}</div>
        @endif

        @if ($hasPasscodeConfigured)
            <form method="POST" action="{{ $prefix }}/login">
                @csrf
                <label for="passcode">QA Triage Passcode</label>
                <input id="passcode" name="passcode" type="password" required autofocus placeholder="Enter staging QA passcode">
                <button type="submit">Unlock Triage Board</button>
            </form>
        @else
            <div class="error">
                No <code>QA_REPORTER_TRIAGE_PASSCODE</code> is configured for password login.
            </div>
        @endif

        <div class="note">
            Admins or allowlisted emails in <code>QA_REPORTER_TRIAGE_EMAILS</code> also have access once signed in, or developers can query locally with <code>php artisan qa:list</code>.
        </div>
    </div>
</body>
</html>
