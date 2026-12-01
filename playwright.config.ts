import { defineConfig } from '@playwright/test';

/**
 * E2E tests run against the Vite dev server, or against the production build with
 * PW_PREVIEW=1 (run `pnpm build` first). Locally they use the installed Google Chrome; set
 * PW_BUNDLED_CHROMIUM=1 (e.g. in CI, after `pnpm exec playwright install chromium`) to use
 * Playwright's own Chromium instead.
 */
const preview = !!process.env.PW_PREVIEW;
const port = preview ? 5175 : 5174;

export default defineConfig({
  testDir: 'apps/web/e2e',
  outputDir: 'test-results',
  timeout: 60_000,
  // Each test runs WebGL (SwiftShader) plus several workers; launching 5+ Chrome instances at
  // once sometimes timed out (browserType.launch, 180 s). PW_WORKERS overrides the cap.
  workers: Number(process.env.PW_WORKERS) || 3,
  // CI runners are slower and shared: retry a failed test once (it is then reported as flaky).
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 800 },
    ...(process.env.PW_BUNDLED_CHROMIUM ? {} : { channel: 'chrome' }),
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  },
  webServer: {
    // --bypass-lock: allow running alongside a developer's own `pnpm dev` (Vite 8 project lock).
    command: preview
      ? `pnpm --filter @rcj/web preview --port ${port} --strictPort`
      : `pnpm --filter @rcj/web dev --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
