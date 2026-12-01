import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

async function present(page: Page, slot: number): Promise<number> {
  return page.evaluate((s) => {
    const sim = (window as unknown as { __rcjSim?: { latest: Float32Array | null } }).__rcjSim;
    return sim?.latest ? sim.latest[12 + s * 8]! : NaN;
  }, slot);
}

/** Referee sound cues played so far (E2E hook). */
async function sounds(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { __rcjSounds?: string[] }).__rcjSounds?.slice() ?? [],
  );
}

test('automatic referee: whistles, calls out of bounds and removes the robot; human returns it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect.poll(() => present(page, 0), { timeout: 30_000 }).toBe(1);

  // R1's sketch strafes right, straight into the side wall.
  await page.getByRole('button', { name: '</> Code' }).click();
  const code = page.getByLabel('Code panel', { exact: true });
  await code.locator('.monaco-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(
    '#include <Jason.h>\nvoid setup() { robot.begin(); }\nvoid loop() { robot.rect_ctrl(200, 0, 0); }\n',
  );
  await page.getByRole('button', { name: '</> Code' }).click();

  // Competition: R1 alone (1v0), automatic referee (the default), 2026 rules.
  await page.getByRole('button', { name: 'Match', exact: true }).click();
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await page.getByRole('button', { name: 'Compile', exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 180_000 });
  await run.click();

  const panel = page.getByLabel('Match', { exact: true });
  await panel.getByRole('button', { name: 'Start match' }).click();
  const board = page.getByLabel('Scoreboard');
  // No whistle button in auto mode: the referee blows it.
  await expect(panel.getByRole('button', { name: '▶ Whistle' })).toHaveCount(0);
  await expect(board).toContainText('Playing', { timeout: 10_000 });

  // R1 touches the wall: out of bounds, removed for a minute.
  await expect(page.getByLabel('Penalties')).toContainText('R1 out of bounds', { timeout: 15_000 });
  await expect.poll(() => present(page, 0)).toBe(0);
  await expect(page.getByLabel('Referee log')).toContainText('touched a wall (2026 §2.8.1)');
  // Referee sounds: the kick-off whistle, then the spoken call.
  await expect
    .poll(() => sounds(page))
    .toEqual(expect.arrayContaining(['whistle:start', 'speak:Number 1 out']));
  await page.getByRole('button', { name: '2D' }).click();
  await page.screenshot({ path: `${SHOTS}/referee-auto.png` });

  // Human referee: return the robot early.
  await page
    .getByRole('group', { name: 'Referee mode' })
    .getByRole('button', { name: 'Human' })
    .click();
  await page.getByLabel('Penalties').getByRole('button', { name: 'Return' }).click();
  await expect.poll(() => present(page, 0)).toBe(1);
  await expect(page.getByLabel('Referee log')).toContainText('Returned by the referee');

  expect(errors).toEqual([]);
});

test('automatic referee counts down to lack of progress out loud', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect.poll(() => present(page, 0), { timeout: 30_000 }).toBe(1);

  // R1 does nothing: after the whistle the ball stays still on the centre spot.
  await page.getByRole('button', { name: '</> Code' }).click();
  await page.getByLabel('Code panel', { exact: true }).locator('.monaco-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(
    '#include <Jason.h>\nvoid setup() { robot.begin(); }\nvoid loop() {}\n',
  );
  await page.getByRole('button', { name: '</> Code' }).click();

  await page.getByRole('button', { name: 'Match', exact: true }).click();
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await page.getByRole('button', { name: 'Compile', exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 180_000 });
  await run.click();
  await page
    .getByLabel('Match', { exact: true })
    .getByRole('button', { name: 'Start match' })
    .click();

  // 2026 rules: a still ball for 2 s, then the referee's count of 3, then the call.
  await expect.poll(() => sounds(page), { timeout: 30_000 }).toContain('speak:Lack of progress');
  const said = (await sounds(page)).filter((s) => s.startsWith('speak:'));
  const at = (s: string) => said.indexOf(`speak:${s}`);
  expect(at('Lack of progress in 3')).toBeGreaterThanOrEqual(0);
  expect(at('2')).toBeGreaterThan(at('Lack of progress in 3'));
  expect(at('1')).toBeGreaterThan(at('2'));
  expect(at('Lack of progress')).toBeGreaterThan(at('1'));
  expect(errors).toEqual([]);
});
