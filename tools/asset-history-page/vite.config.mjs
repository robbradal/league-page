// Builds dist/app.js (an IIFE exposing window.LeagueHistory.mount) from the Svelte component.
// Run from the repo root:  npx vite build --config tools/asset-history-page/vite.config.mjs
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));

export default {
    root: here,
    logLevel: 'warn',
    plugins: [svelte({ emitCss: false, compilerOptions: { dev: false } })],
    resolve: { alias: { '$app/environment': path.join(here, 'env-shim.js') } },
    build: {
        outDir: process.env.OUT_DIR || path.join(here, 'dist'),
        emptyOutDir: false,
        lib: { entry: path.join(here, 'entry.js'), name: 'LeagueHistory', formats: ['iife'], fileName: () => 'app.js' },
        minify: true,
    },
};
