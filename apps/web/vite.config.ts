import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { splitLargeAssets } from './splitAssets.ts';

// SharedArrayBuffer (robot lockstep, phase 3) needs cross-origin isolation (CLAUDE.md §5).
const crossOriginIsolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react(), tailwindcss(), splitLargeAssets()],
  server: { headers: crossOriginIsolation },
  preview: { headers: crossOriginIsolation },
  worker: { format: 'es' },
  // @yowasp/clang locates its WebAssembly and sysroot via `new URL(..., import.meta.url)`;
  // pre-bundling would break those relative URLs.
  optimizeDeps: { exclude: ['@yowasp/clang'] },
});
