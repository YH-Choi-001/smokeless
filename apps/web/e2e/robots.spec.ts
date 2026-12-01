import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

/** Reads a robot field from the latest snapshot via the dev-only `window.__rcjSim` hook. */
async function robotField(page: Page, slot: number, field: number): Promise<number> {
  return page.evaluate(
    ([s, f]) => {
      // The hook may not exist yet during first-load dependency optimisation; poll until it does.
      const sim = (window as unknown as { __rcjSim?: { latest: Float32Array | null } }).__rcjSim;
      return sim?.latest ? sim.latest[12 + s! * 8 + f!]! : NaN;
    },
    [slot, field],
  );
}

test('keyboard-drives robot 1, deploys robot 3, and dribbles/kicks without errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  // R1 is deployed by default. First load can be slow (dev-server dependency optimisation).
  await expect.poll(() => robotField(page, 0, 0), { timeout: 30_000 }).toBe(1);

  // The simulation needs R1's code compiled before it can run.
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeDisabled();
  await page.getByRole('button', { name: 'Compile', exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 180_000 });
  // Hand R1 to the keyboard: stop its program (a running program owns its robot).
  await page.getByRole('button', { name: '</> Code' }).click();
  await page
    .getByLabel('Code panel', { exact: true })
    .getByRole('button', { name: /Stop/ })
    .click();
  await page.getByRole('button', { name: '</> Code' }).click();
  await run.click();
  const x0 = await robotField(page, 0, 1);

  // Drive forward (towards +X) for a moment.
  await page.locator('canvas').click({ position: { x: 900, y: 700 } });
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  await expect.poll(() => robotField(page, 0, 1)).toBeGreaterThan(x0 + 0.3);

  // Turn clockwise with E: student heading moves off 0.
  await page.keyboard.down('e');
  await page.waitForTimeout(300);
  await page.keyboard.up('e');
  await expect(page.getByText(/heading (?!0°)\d+°/)).toBeVisible();

  // re-0° only clears the gyro drift: 0° stays the start heading, so the gyro keeps
  // following the robot's heading instead of jumping to 0°.
  await page.waitForTimeout(300); // let the turn settle
  await page.getByRole('button', { name: 're-0°' }).click();
  await expect
    .poll(async () => {
      const text = (await page.getByText(/gyro \d+°/).textContent()) ?? '';
      const heading = Number(text.match(/heading (\d+)°/)?.[1]);
      const gyro = Number(text.match(/gyro (\d+)°/)?.[1]);
      const d = Math.abs(heading - gyro);
      return Math.min(d, 360 - d);
    })
    .toBeLessThanOrEqual(1);
  await expect(page.getByText(/gyro (?!0°)\d+°/)).toBeVisible();

  // Dribbler on, then kick.
  await page.keyboard.press('f');
  await expect(page.getByText(/dribbler on/)).toBeVisible();
  await page.keyboard.press(' ');

  // Deploy robot 3: its code is not compiled yet, so the simulation pauses and cannot run.
  await page.getByLabel('Deploy robot 3').check();
  await expect.poll(() => robotField(page, 2, 0)).toBe(1);
  await expect(run).toBeDisabled();
  await expect(page.getByLabel('Simulation status')).toContainText('R3 needs compiling');

  // Keys 1–4 select a robot; Ctrl + digit is left to the browser.
  const robotButton = (n: number) => page.getByRole('button', { name: `R${n}`, exact: true });
  await expect(robotButton(1)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('canvas').click({ position: { x: 900, y: 700 } });
  await page.keyboard.press('3');
  await expect(robotButton(3)).toHaveAttribute('aria-pressed', 'true');
  await expect(robotButton(1)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+2');
  await expect(robotButton(3)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');
  await expect(robotButton(1)).toHaveAttribute('aria-pressed', 'true');

  await page.screenshot({ path: `${SHOTS}/robots-3d.png` });
  await page.getByRole('button', { name: '2D' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/robots-2d.png` });

  expect(errors).toEqual([]);
});
