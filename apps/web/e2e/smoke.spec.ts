import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

async function simTime(page: Page): Promise<number> {
  const text = await page.getByText(/t = [\d.]+ s/).textContent();
  return Number(/t = ([\d.]+)/.exec(text ?? '')?.[1] ?? NaN);
}

test('loads cross-origin isolated, runs the sim, and switches field and view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  // SharedArrayBuffer prerequisite (CLAUDE.md §5).
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  await expect(page.locator('canvas')).toBeVisible();
  // With no robot on the field there is no code to compile, so the simulation may run.
  await page.getByLabel('Deploy robot 1').uncheck();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  // The sim worker is stepping: the clock advances.
  await expect.poll(() => simTime(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
  await page.screenshot({ path: `${SHOTS}/2026-3d.png` });

  // Shoot at the yellow goal; the physics layer reports the back-wall contact.
  await page.getByLabel('Shot speed').fill('4');
  await page.getByRole('button', { name: '→ Yellow' }).click();
  await expect(page.getByText(/ball hit yellow goal back wall/)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: '2D' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/2026-2d.png` });

  await page
    .getByRole('group', { name: 'Field edition' })
    .getByRole('button', { name: '2018' })
    .click();
  await expect.poll(() => simTime(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
  await page.screenshot({ path: `${SHOTS}/2018-2d.png` });

  await page.getByRole('button', { name: '3D' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/2018-3d.png` });

  expect(errors).toEqual([]);
});

test('serves the security headers from public/_headers', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response?.headers() ?? {};
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['x-permitted-cross-domain-policies']).toBe('none');
  expect(headers['permissions-policy']).toContain('camera=()');
  // Only `pnpm preview` serves the CSP (the dev server needs inline scripts for React Refresh).
  // The other tests then run under it, so a blocked resource fails them as a console error.
  if (process.env.PW_PREVIEW) {
    expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  }
});
