<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>Unlock QA Triage | {{ $appName }}</title>
    <script>
        (function () {
            try {
                var saved = window.localStorage.getItem('theme');
                if (saved === 'dark') {
                    document.documentElement.classList.add('dark');
                }
            } catch (e) {}
        })();
    </script>
    {!! $assetTags !!}
</head>
<body class="antialiased bg-slate-50 dark:bg-[#0c0f16]">
    <div id="qa-triage-login-root"></div>
    <script id="qa-triage-login-props" type="application/json">{!! json_encode($props, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) !!}</script>
</body>
</html>
