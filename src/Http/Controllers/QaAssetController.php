<?php

namespace SkillBloomer\QaReporter\Http\Controllers;

use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\File;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class QaAssetController extends Controller
{
    public function asset(string $file): BinaryFileResponse
    {
        $clean = ltrim(str_replace('\\', '/', $file), '/');
        abort_if($clean === '' || str_contains($clean, '..'), 404);

        $distRoot = realpath(__DIR__.'/../../../dist');
        abort_if($distRoot === false, 404);

        $target = realpath($distRoot.DIRECTORY_SEPARATOR.$clean);
        abort_if(
            $target === false
            || ! str_starts_with($target, $distRoot.DIRECTORY_SEPARATOR)
            || ! File::isFile($target),
            404
        );

        $ext = strtolower(pathinfo($target, PATHINFO_EXTENSION));
        $mime = match ($ext) {
            'js', 'mjs' => 'application/javascript; charset=UTF-8',
            'css' => 'text/css; charset=UTF-8',
            'json' => 'application/json; charset=UTF-8',
            'svg' => 'image/svg+xml',
            'png' => 'image/png',
            default => 'application/octet-stream',
        };

        return response()->file($target, [
            'Content-Type' => $mime,
            'Cache-Control' => 'public, max-age=86400',
        ]);
    }

    /**
     * Resolve prebuilt package HTML asset tags for a given Vite manifest entry key
     * (`resources/js/standalone.tsx`, `resources/js/console-standalone.tsx`, `resources/js/login-standalone.tsx`).
     */
    public static function renderEntryTags(string $entryKey): string
    {
        $prefix = '/'.trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
        $publishedManifest = public_path('vendor/qa-reporter/.vite/manifest.json');
        $packageManifest = __DIR__.'/../../../dist/.vite/manifest.json';

        if (File::isFile($publishedManifest)) {
            $manifestPath = $publishedManifest;
            $baseUrl = '/vendor/qa-reporter';
        } elseif (File::isFile($packageManifest)) {
            $manifestPath = $packageManifest;
            $baseUrl = $prefix.'/assets';
        } else {
            return '';
        }

        $decoded = json_decode((string) File::get($manifestPath), true);
        if (! is_array($decoded) || ! is_array($decoded[$entryKey] ?? null)) {
            return '';
        }

        $entry = $decoded[$entryKey];
        $tags = [];

        $visitedCss = [];
        $collectCss = function (array $node) use (&$collectCss, &$tags, &$visitedCss, $decoded, $baseUrl): void {
            foreach ((array) ($node['css'] ?? []) as $cssFile) {
                if (is_string($cssFile) && ! isset($visitedCss[$cssFile])) {
                    $visitedCss[$cssFile] = true;
                    $tags[] = '<link rel="stylesheet" href="'.$baseUrl.'/'.ltrim($cssFile, '/').'">';
                }
            }
            foreach ((array) ($node['imports'] ?? []) as $imp) {
                if (is_string($imp) && is_array($decoded[$imp] ?? null)) {
                    $collectCss($decoded[$imp]);
                }
            }
        };
        $collectCss($entry);

        if (! empty($entry['file']) && is_string($entry['file'])) {
            $tags[] = '<script type="module" src="'.$baseUrl.'/'.ltrim($entry['file'], '/').'"></script>';
        }

        return implode("\n", $tags);
    }
}
