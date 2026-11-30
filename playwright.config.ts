import { defineConfig } from '@playwright/test';

/**
 * E2E tests run against the Vite dev server. Locally they use the installed Google Chrome;
 * set PW_BUNDLED_CHROMIUM=1 (e.g. in CI, after `pnpm exec playwright install chromium`)
 * to use Playwright's own Chromium instead.
 */
export default defineConfig({
  testDir: 'apps/web/e2e',
  outputDir: 'test-results',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5174',
    viewport: { width: 1280, height: 800 },
    ...(process.env.PW_BUNDLED_CHROMIUM ? {} : { channel: 'chrome' }),
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  },
  webServer: {
    // --bypass-lock: allow running alongside a developer's own `pnpm dev` (Vite 8 project lock).
    command: 'pnpm --filter @rcj/web dev --port 5174 --strictPort --bypass-lock',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
