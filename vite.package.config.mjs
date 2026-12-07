import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
const tailwindcss = require('tailwindcss');
const autoprefixer = require('autoprefixer');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    root: __dirname,
    publicDir: false,
    plugins: [react()],
    define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
    },
    css: {
        postcss: {
            plugins: [
                tailwindcss({
                    darkMode: 'class',
                    content: [
                        path.resolve(__dirname, 'resources/js/**/*.{ts,tsx}'),
                        path.resolve(__dirname, 'resources/views/**/*.blade.php'),
                    ],
                    theme: {
                        extend: {},
                    },
                    plugins: [],
                }),
                autoprefixer(),
            ],
        },
    },
    build: {
        outDir: path.resolve(__dirname, 'dist'),
        emptyOutDir: true,
        manifest: true,
        rollupOptions: {
            input: {
                widget: path.resolve(__dirname, 'resources/js/standalone.tsx'),
                console: path.resolve(__dirname, 'resources/js/console-standalone.tsx'),
                login: path.resolve(__dirname, 'resources/js/login-standalone.tsx'),
            },
        },
    },
});
