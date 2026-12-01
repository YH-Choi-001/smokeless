import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

async function robotX(page: Page, slot: number): Promise<number> {
  return page.evaluate((s) => {
    // The hook may not exist yet during first-load dependency optimisation; poll until it does.
    const sim = (window as unknown as { __rcjSim?: { latest: Float32Array | null } }).__rcjSim;
    return sim?.latest ? sim.latest[12 + s * 8 + 1]! : NaN;
  }, slot);
}

test('compiles a sketch in the browser and runs it on robot 1', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await page.getByRole('button', { name: '</> Code' }).click();
  const panel = page.getByLabel('Code panel', { exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.monaco-editor')).toBeVisible({ timeout: 30_000 });

  // First load can be slow (dev-server dependency optimisation, three browsers at once).
  await expect.poll(() => robotX(page, 0), { timeout: 30_000 }).not.toBeNaN();
  const x0 = await robotX(page, 0);
  // The simulation cannot run until R1's code is compiled.
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeDisabled();
  await expect(page.getByLabel('Simulation status')).toContainText('R1 needs compiling');
  await page.screenshot({ path: `${SHOTS}/compile-gate.png` });
  await panel.getByRole('button', { name: /Compile & run/ }).click();
  // First compile downloads the toolchain (~100 MB from the dev server).
  await expect(panel.getByRole('status')).toHaveText(/Running/, { timeout: 180_000 });
  await expect(run).toBeEnabled();
  await run.click();
  await expect(panel.getByLabel('Serial output')).toContainText('Striker ready', {
    timeout: 20_000,
  });
  // The default sketch chases the ball with the IR ring and reports what it sees.
  await expect(panel.getByLabel('Serial output')).toContainText(
    /ball \d+ deg, strength \d+, front \d+ cm/,
    { timeout: 20_000 },
  );
  // It drives towards the ball: the robot leaves its start position.
  await expect
    .poll(() => robotX(page, 0).then((x) => Math.abs(x - x0)), { timeout: 10_000 })
    .toBeGreaterThan(0.2);
  await page.screenshot({ path: `${SHOTS}/program-running.png` });
  await page.getByRole('button', { name: '2D' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/program-running-2d.png` });
  await page.getByRole('button', { name: '3D' }).click();

  await panel.getByRole('button', { name: /Stop/ }).click();
  await expect(panel.getByRole('status')).toHaveText(/Stopped/);

  // A compile error is reported on the student's line.
  await panel.locator('.monaco-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('void setup() {\n  undefinedThing = 1;\n}\nvoid loop() {}\n');
  // Edited code is no longer compiled: the simulation pauses and cannot run.
  await expect(run).toBeDisabled();
  await expect(page.getByLabel('Simulation status')).toContainText('R1 needs compiling');
  await panel.getByRole('button', { name: /Compile & run/ }).click();
  await expect(panel.getByRole('status')).toHaveText(/Compile failed/, { timeout: 60_000 });
  await expect(panel.getByLabel('Diagnostics')).toContainText(/error line 2: .*undefinedThing/);
  await page.screenshot({ path: `${SHOTS}/program-error.png` });

  expect(errors).toEqual([]);
});
