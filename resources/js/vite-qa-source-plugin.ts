interface VitePluginMinimal {
    name: string;
    enforce?: 'pre' | 'post';
    transform?: (code: string, id: string) => { code: string; map: null } | null;
}

/**
 * Lightweight opt-in Vite transform that stamps `data-qa-file="rel/path.tsx:line"`
 * onto opening JSX elements in components/pages during dev or staging builds.
 * Zero Node type dependencies so projects without `@types/node` typecheck cleanly.
 */
export function qaSourceTagPlugin(options?: {
    enabled?: boolean;
    rootDir?: string;
    includeDirs?: string[];
}): VitePluginMinimal {
    const enabled = options?.enabled ?? true;
    const rootDir = (options?.rootDir ?? '').replace(/\\/g, '/').replace(/\/$/, '');
    const includeDirs = options?.includeDirs ?? ['resources/js/pages/', 'resources/js/components/'];

    return {
        name: 'qa-reporter-source-tags',
        enforce: 'pre',
        transform(code: string, id: string) {
            if (!enabled) {
                return null;
            }
            const cleanId = id.split('?')[0].replace(/\\/g, '/');
            if (!/\.(tsx|jsx)$/.test(cleanId)) {
                return null;
            }

            let rel = cleanId;
            if (rootDir && rel.startsWith(`${rootDir}/`)) {
                rel = rel.slice(rootDir.length + 1);
            } else {
                const matchedPrefix = includeDirs.find((prefix) => rel.includes(prefix));
                if (!matchedPrefix) {
                    return null;
                }
                rel = rel.slice(rel.indexOf(matchedPrefix));
            }

            if (!includeDirs.some((prefix) => rel.startsWith(prefix))) {
                return null;
            }

            const lines = code.split('\n');
            let modified = false;
            const out = lines.map((line, idx) => {
                if (
                    /(return\s*\(\s*)?<(button|a|form|section|table|h1|h2|h3)(\s|>)/.test(line) &&
                    !line.includes('data-qa-file')
                ) {
                    modified = true;
                    return line.replace(
                        /<(button|a|form|section|table|h1|h2|h3)(\s|>)/,
                        `<$1 data-qa-file="${rel}:${idx + 1}"$2`,
                    );
                }
                return line;
            });

            if (!modified) {
                return null;
            }

            return { code: out.join('\n'), map: null };
        },
    };
}
