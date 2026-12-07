<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\File;
use ReflectionFunction;
use ReflectionMethod;
use SkillBloomer\QaReporter\Models\QaIssueReport;

/**
 * Resolves real editor file paths and line numbers for an issue report:
 * - Backend Controller & Method (+ FormRequest) via Laravel router reflection
 * - Frontend Inertia Page TSX, Layout, and matched imported component files + line numbers
 */
class SourceLocationResolver
{
    /**
     * @param  array<string, mixed>  $elementContext
     * @return array<string, mixed>
     */
    public function resolve(
        string $pageUrl,
        ?string $routeName,
        ?string $inertiaComponent,
        array $elementContext = [],
    ): array {
        $result = [
            'frontend_page' => null,
            'frontend_page_ide_url' => null,
            'frontend_layout' => null,
            'matched_component' => null,
            'matched_components' => [],
            'related_components' => [],
            'backend_controller' => null,
            'form_requests' => [],
            'debug_source' => null,
        ];

        $rawTargets = is_array($elementContext['targets'] ?? null) && $elementContext['targets'] !== []
            ? $elementContext['targets']
            : ($elementContext !== [] ? [$elementContext] : []);

        $debugSource = $elementContext['debug_source'] ?? ($rawTargets[0]['debug_source'] ?? null);
        if (is_array($debugSource) && ! empty($debugSource['fileName'])) {
            $result['debug_source'] = $this->normalizeEditorPath((string) $debugSource['fileName'])
                .(isset($debugSource['lineNumber']) ? ':'.$debugSource['lineNumber'] : '');
        } elseif (! empty($elementContext['qa_file']) || ! empty($rawTargets[0]['qa_file'])) {
            $result['debug_source'] = (string) ($elementContext['qa_file'] ?? $rawTargets[0]['qa_file']);
        }

        $imports = [];
        $allFiles = [];

        if ($inertiaComponent !== null && $inertiaComponent !== '') {
            $pageFile = $this->findInertiaPageFile($inertiaComponent);
            $result['frontend_page'] = $pageFile;
            $result['frontend_page_ide_url'] = QaIssueReport::ideLink($pageFile);
            $result['frontend_layout'] = $this->guessLayoutFile($inertiaComponent);

            if ($pageFile !== null) {
                $imports = $this->extractFrontendImports($pageFile);
                $allFiles = array_merge([$pageFile], $imports);
            }
        }

        if ($rawTargets !== []) {
            $matchedList = [];
            foreach ($rawTargets as $idx => $targetItem) {
                if (! is_array($targetItem)) {
                    continue;
                }
                $matched = $this->pinpointComponentMatch($allFiles, $targetItem);
                if ($matched !== null) {
                    $matched['ide_url'] = QaIssueReport::ideLink($matched['file'], $matched['line']);
                    $matched['target_index'] = $idx + 1;
                    $matched['note'] = $targetItem['note'] ?? null;
                    $matched['selector'] = $targetItem['selector'] ?? null;
                    $matchedList[] = $matched;
                }
            }

            $result['matched_components'] = $matchedList;
            $result['matched_component'] = $matchedList[0] ?? null;
            $result['related_components'] = $this->resolveRelatedTargetComponents($imports, $rawTargets, $matchedList);
        }

        $routeMatch = $this->resolveBackendRoute($pageUrl, $routeName);
        if ($routeMatch !== null) {
            $ctrl = $routeMatch['controller'];
            $ctrl['ide_url'] = QaIssueReport::ideLink($ctrl['file'] ?? null, $ctrl['start_line'] ?? null);
            $result['backend_controller'] = $ctrl;
            $result['form_requests'] = $routeMatch['form_requests'];
        }

        return $result;
    }

    private function findInertiaPageFile(string $component): ?string
    {
        $trimmed = trim($component, '/');
        $candidates = [
            'resources/js/pages/'.$trimmed.'.tsx',
            'resources/js/pages/'.$trimmed.'.jsx',
            'resources/js/pages/'.$trimmed.'/Index.tsx',
        ];

        foreach ($candidates as $rel) {
            if (File::isFile(base_path($rel))) {
                return $rel;
            }
        }

        if (str_starts_with($trimmed, 'qa-reporter/')) {
            $name = substr($trimmed, strlen('qa-reporter/'));
            $pkgRel = 'packages/qa-reporter/resources/js/Qa'.$name.'.tsx';
            if (File::isFile(base_path($pkgRel))) {
                return $pkgRel;
            }
        }

        return null;
    }

    private function guessLayoutFile(string $component): ?string
    {
        $lower = strtolower($component);
        $map = [
            'instructor/' => 'resources/js/layouts/instructor-layout.tsx',
            'admin/' => 'resources/js/layouts/AdminLayout.tsx',
            'student/' => 'resources/js/layouts/student-layout.tsx',
            'frontend/' => 'resources/js/layouts/FrontendLayout.tsx',
        ];

        foreach ($map as $prefix => $rel) {
            if (str_starts_with($lower, $prefix) && File::isFile(base_path($rel))) {
                return $rel;
            }
        }

        return null;
    }

    /**
     * @return list<string>
     */
    private function extractFrontendImports(string $relativeFile): array
    {
        $fullPath = base_path($relativeFile);
        if (! File::isFile($fullPath) || File::size($fullPath) > 300000) {
            return [];
        }

        $content = File::get($fullPath);
        if (! preg_match_all('/from\s+[\'"](@\/[^\'"]+|\.\.?\/[^\'"]+|@qa-reporter\/[^\'"]+)[\'"]/', $content, $matches)) {
            return [];
        }

        $resolved = [];
        $dir = dirname($relativeFile);

        foreach ($matches[1] as $spec) {
            $baseRel = null;
            if (str_starts_with($spec, '@/')) {
                $baseRel = 'resources/js/'.substr($spec, 2);
            } elseif (str_starts_with($spec, '@qa-reporter/')) {
                $baseRel = 'packages/qa-reporter/resources/js/'.substr($spec, 13);
            } elseif (str_starts_with($spec, './') || str_starts_with($spec, '../')) {
                $baseRel = $this->normalizeRelativeJoin($dir, $spec);
            }

            if ($baseRel === null) {
                continue;
            }

            foreach ([$baseRel, $baseRel.'.tsx', $baseRel.'.ts', $baseRel.'.jsx', $baseRel.'/index.tsx'] as $cand) {
                if (File::isFile(base_path($cand)) && ! in_array($cand, $resolved, true)) {
                    $resolved[] = $cand;
                    break;
                }
            }
        }

        return $resolved;
    }

    /**
     * Resolves ONLY component files directly related to the picked target(s)'
     * React component hierarchy or JSX source tags (instead of dumping all page imports).
     *
     * @param  list<string>  $imports
     * @param  list<mixed>  $rawTargets
     * @param  list<array<string, mixed>>  $matchedList
     * @return list<string>
     */
    private function resolveRelatedTargetComponents(array $imports, array $rawTargets, array $matchedList): array
    {
        $matchedFiles = array_values(array_filter(array_column($matchedList, 'file')));
        $targetComponentNames = [];

        foreach ($rawTargets as $targetItem) {
            if (! is_array($targetItem)) {
                continue;
            }
            foreach ((array) ($targetItem['react_components'] ?? []) as $compName) {
                if (is_string($compName) && $compName !== '') {
                    $targetComponentNames[strtolower($compName)] = true;
                }
            }
        }

        if ($targetComponentNames === [] || $imports === []) {
            return [];
        }

        $related = [];
        foreach ($imports as $importPath) {
            if (in_array($importPath, $matchedFiles, true)) {
                continue;
            }
            $base = strtolower(pathinfo($importPath, PATHINFO_FILENAME));
            if ($base === 'index') {
                $base = strtolower(basename(dirname($importPath)));
            }
            if (isset($targetComponentNames[$base])) {
                $related[] = $importPath;
            }
        }

        return array_values(array_unique(array_slice($related, 0, 8)));
    }

    /**
     * Searches imported TSX/TS files for picked element clues (qa_file, debug_source, text, id, aria-label)
     * so minified staging builds still report real editor files & line numbers.
     *
     * @param  list<string>  $candidateFiles
     * @param  array<string, mixed>  $elementContext
     * @return array{file: string, line: int, matched_by: string, snippet: string}|null
     */
    private function pinpointComponentMatch(array $candidateFiles, array $elementContext): ?array
    {
        $directSource = $elementContext['qa_file'] ?? null;
        if (! is_string($directSource) && is_array($elementContext['debug_source'] ?? null) && ! empty($elementContext['debug_source']['fileName'])) {
            $directSource = $this->normalizeEditorPath((string) $elementContext['debug_source']['fileName'])
                .(isset($elementContext['debug_source']['lineNumber']) ? ':'.$elementContext['debug_source']['lineNumber'] : '');
        }

        if (is_string($directSource) && $directSource !== '') {
            if (preg_match('/^(.+):(\d+)$/', $directSource, $m) === 1) {
                $relPath = ltrim($m[1], '/');
                $lineNum = max(1, (int) $m[2]);
            } else {
                $relPath = ltrim($directSource, '/');
                $lineNum = 1;
            }

            $full = base_path($relPath);
            if (File::isFile($full) && File::size($full) <= 400000) {
                $lines = @file($full, FILE_IGNORE_NEW_LINES);
                if (is_array($lines) && $lines !== []) {
                    $idx = min(count($lines) - 1, $lineNum - 1);
                    $start = max(0, $idx - 1);
                    $end = min(count($lines) - 1, $idx + 2);
                    $excerptLines = [];
                    for ($i = $start; $i <= $end; $i++) {
                        $excerptLines[] = ($i + 1).': '.$lines[$i];
                    }

                    return [
                        'file' => $relPath,
                        'line' => $idx + 1,
                        'matched_by' => 'exact JSX source',
                        'snippet' => implode("\n", $excerptLines),
                    ];
                }
            }
        }

        $clues = [];

        $text = trim((string) ($elementContext['text'] ?? ''));
        if ($text !== '' && mb_strlen($text) >= 4 && mb_strlen($text) <= 60) {
            $clues[] = ['type' => 'text', 'needle' => $text];
            $firstWords = implode(' ', array_slice(preg_split('/\s+/', $text) ?: [], 0, 3));
            if ($firstWords !== $text && mb_strlen($firstWords) >= 4) {
                $clues[] = ['type' => 'text', 'needle' => $firstWords];
            }
        }

        $id = trim((string) ($elementContext['id'] ?? ''));
        if ($id !== '' && strlen($id) >= 3) {
            $clues[] = ['type' => 'id', 'needle' => $id];
        }

        $ariaLabel = trim((string) ($elementContext['aria_label'] ?? ''));
        if ($ariaLabel !== '' && mb_strlen($ariaLabel) >= 4) {
            $clues[] = ['type' => 'aria-label', 'needle' => $ariaLabel];
        }

        if ($clues === []) {
            return null;
        }

        foreach ($candidateFiles as $rel) {
            $full = base_path($rel);
            if (! File::isFile($full) || File::size($full) > 400000) {
                continue;
            }

            $lines = @file($full, FILE_IGNORE_NEW_LINES);
            if (! is_array($lines)) {
                continue;
            }

            foreach ($clues as $clue) {
                foreach ($lines as $idx => $lineText) {
                    if (stripos($lineText, $clue['needle']) !== false) {
                        $start = max(0, $idx - 1);
                        $end = min(count($lines) - 1, $idx + 2);
                        $excerptLines = [];
                        for ($i = $start; $i <= $end; $i++) {
                            $excerptLines[] = ($i + 1).': '.$lines[$i];
                        }

                        return [
                            'file' => $rel,
                            'line' => $idx + 1,
                            'matched_by' => $clue['type'].': '.$clue['needle'],
                            'snippet' => implode("\n", $excerptLines),
                        ];
                    }
                }
            }
        }

        return null;
    }

    /**
     * @return array{controller: array<string, mixed>, form_requests: list<string>}|null
     */
    private function resolveBackendRoute(string $pageUrl, ?string $routeName): ?array
    {
        try {
            $router = app('router');
            $route = null;

            if ($routeName !== null && $routeName !== '') {
                $route = $router->getRoutes()->getByName($routeName);
            }

            if (! $route instanceof Route && $pageUrl !== '') {
                $subRequest = Request::create($pageUrl, 'GET');
                $route = $router->getRoutes()->match($subRequest);
            }

            if (! $route instanceof Route) {
                return null;
            }

            $action = $route->getAction();
            $uses = $action['uses'] ?? null;

            if ($uses instanceof \Closure) {
                $ref = new ReflectionFunction($uses);

                return [
                    'controller' => [
                        'name' => $route->getName(),
                        'uri' => $route->uri(),
                        'action' => 'Closure',
                        'file' => $this->normalizeEditorPath((string) $ref->getFileName()),
                        'start_line' => $ref->getStartLine(),
                        'end_line' => $ref->getEndLine(),
                    ],
                    'form_requests' => [],
                ];
            }

            if (is_string($uses) && str_contains($uses, '@')) {
                [$class, $method] = explode('@', $uses, 2);
                if (class_exists($class) && method_exists($class, $method)) {
                    $ref = new ReflectionMethod($class, $method);
                    $formRequests = [];
                    foreach ($ref->getParameters() as $param) {
                        $type = $param->getType();
                        if ($type instanceof \ReflectionNamedType && ! $type->isBuiltin()) {
                            $typeName = $type->getName();
                            if (str_contains($typeName, 'Request')) {
                                $formRequests[] = $typeName;
                            }
                        }
                    }

                    return [
                        'controller' => [
                            'name' => $route->getName(),
                            'uri' => $route->uri(),
                            'action' => $class.'@'.$method,
                            'file' => $this->normalizeEditorPath((string) $ref->getFileName()),
                            'start_line' => $ref->getStartLine(),
                            'end_line' => $ref->getEndLine(),
                        ],
                        'form_requests' => $formRequests,
                    ];
                }
            }
        } catch (\Throwable) {
            return null;
        }

        return null;
    }

    private function normalizeEditorPath(string $path): string
    {
        $root = rtrim(str_replace('\\', '/', base_path()), '/').'/';
        $normalized = str_replace('\\', '/', $path);

        return str_starts_with($normalized, $root)
            ? substr($normalized, strlen($root))
            : $normalized;
    }

    private function normalizeRelativeJoin(string $baseDir, string $relative): string
    {
        $parts = array_filter(explode('/', str_replace('\\', '/', $baseDir.'/'.$relative)), static fn ($p) => $p !== '' && $p !== '.');
        $stack = [];
        foreach ($parts as $part) {
            if ($part === '..') {
                array_pop($stack);
            } else {
                $stack[] = $part;
            }
        }

        return implode('/', $stack);
    }
}
