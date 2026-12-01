import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { splitLargeAssets } from './splitAssets.ts';

/** The `/*` block of public/_headers: the headers production serves on every path. */
function productionHeaders(): Record<string, string> {
  const lines = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8').split('\n');
  const headers: Record<string, string> = {};
  let inBlock = false;
  for (const line of lines) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      inBlock = line.trim() === '/*';
      continue;
    }
    if (!inBlock) continue;
    const colon = line.indexOf(':');
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return headers;
}

const production = productionHeaders();

// Local servers are plain HTTP: HSTS and upgrade-insecure-requests would break them.
const previewHeaders = { ...production };
delete previewHeaders['Strict-Transport-Security'];
previewHeaders['Content-Security-Policy'] = production['Content-Security-Policy']
  .split(';')
  .map((d) => d.trim())
  .filter((d) => d !== 'upgrade-insecure-requests')
  .join('; ');

// The dev server also needs inline scripts (React Refresh) and a websocket (HMR): no CSP there.
// Cross-origin isolation is still required for SharedArrayBuffer (CLAUDE.md §5).
const devHeaders = { ...previewHeaders };
delete devHeaders['Content-Security-Policy'];

export default defineConfig({
  plugins: [react(), tailwindcss(), splitLargeAssets()],
  server: { headers: devHeaders },
  preview: { headers: previewHeaders },
  worker: { format: 'es' },
  // Never inline WebAssembly as a data: URL (Vite inlines assets under 4 KiB, e.g. one of
  // @yowasp/clang's modules): the CSP's connect-src 'self' blocks fetching data: URLs.
  build: { assetsInlineLimit: (file) => (file.endsWith('.wasm') ? false : undefined) },
  // @yowasp/clang locates its WebAssembly and sysroot via `new URL(..., import.meta.url)`;
  // pre-bundling would break those relative URLs.
  optimizeDeps: { exclude: ['@yowasp/clang'] },
});
