import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

async function robot(page: Page, slot: number): Promise<{ present: number; x: number; z: number }> {
  return page.evaluate((s) => {
    // The hook may not exist yet during first-load dependency optimisation; poll until it does.
    const sim = (window as unknown as { __rcjSim?: { latest: Float32Array | null } }).__rcjSim;
    const b = 12 + s * 8;
    return sim?.latest
      ? { present: sim.latest[b]!, x: sim.latest[b + 1]!, z: sim.latest[b + 3]! }
      : { present: NaN, x: NaN, z: NaN };
  }, slot);
}

/** Referee sound cues played so far (E2E hook). */
async function sounds(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { __rcjSounds?: string[] }).__rcjSounds?.slice() ?? [],
  );
}

test('competition mode: teams, kick-off, whistle, goal, half-time and side swap', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect.poll(() => robot(page, 0).then((r) => r.present), { timeout: 30_000 }).toBe(1);

  // Give R1 a compiled program (the default IR chaser) in development mode.
  await page.getByRole('button', { name: '</> Code' }).click();
  const code = page.getByLabel('Code panel', { exact: true });
  await code.getByRole('button', { name: /Compile & run/ }).click();
  await expect(code.getByRole('status')).toHaveText(/Running/, { timeout: 180_000 });
  await page.getByRole('button', { name: '</> Code' }).click();

  // Competition mode: R1 home (already on the field), R3 away → 1v1.
  await page.getByRole('button', { name: 'Match', exact: true }).click();
  await page.getByLabel('Team of robot 3').selectOption('away');
  const panel = page.getByLabel('Match', { exact: true });
  await expect(panel).toContainText('1v1');

  // R3's code is not compiled yet: compile everything on the field, then run the simulation.
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeDisabled();
  await page.getByRole('button', { name: 'Compile', exact: true }).click();
  await expect(run).toBeEnabled({ timeout: 60_000 });
  await run.click();

  // Human referee: the whistle, goals and half-time are called from the panel.
  await page
    .getByRole('group', { name: 'Referee mode' })
    .getByRole('button', { name: 'Human' })
    .click();
  await panel.getByRole('button', { name: 'Start match' }).click();
  const board = page.getByLabel('Scoreboard');
  await expect(board).toContainText('Kick-off');
  // Home attacks yellow (+X) and kicks off: R1 20 cm from the ball on its own (−X) half;
  // R3 (away) outside the centre circle on the +X half.
  await expect.poll(() => robot(page, 0).then((r) => r.x)).toBeCloseTo(-0.2, 2);
  await expect.poll(() => robot(page, 2).then((r) => r.x)).toBeCloseTo(0.45, 2);

  await panel.getByRole('button', { name: '▶ Whistle' }).click();
  await expect(board).toContainText('Playing');
  await expect.poll(() => sounds(page)).toContain('whistle:start');
  // The countdown runs and R1's program drives it towards the ball.
  await expect(page.getByTestId('match-clock')).not.toHaveText('10:00', { timeout: 5_000 });
  await expect
    .poll(() => robot(page, 0).then((r) => r.x), { timeout: 10_000 })
    .toBeGreaterThan(-0.15);
  await page.getByRole('button', { name: '2D' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/match-playing-2d.png` });

  await panel.getByRole('button', { name: 'Goal home' }).click();
  await expect(page.getByTestId('score')).toHaveText('1 – 0');
  await expect(board).toContainText('Kick-off');
  await expect.poll(() => sounds(page)).toContain('whistle:goal');
  // The team scored against (away) kicks off: R3 now 20 cm from the ball.
  await expect.poll(() => robot(page, 2).then((r) => r.x)).toBeCloseTo(0.2, 2);

  await panel.getByRole('button', { name: 'End half' }).click();
  await expect(board).toContainText('Half-time');
  await expect.poll(() => sounds(page)).toContain('whistle:halftime');
  await panel.getByRole('button', { name: 'Start 2nd half' }).click();
  await expect(board).toContainText('2nd half');
  // Sides swap: home now attacks blue (−X), so R1 stands on the +X half.
  await expect.poll(() => robot(page, 0).then((r) => r.x)).toBeGreaterThan(0);
  // At every kick-off the gyros are zeroed facing the opponent: R1 now faces −X (blue) and reads
  // ≈ 0°, not the ≈ 180° it would read from its first-half zero.
  await expect(page.getByText(/gyro (35\d|[0-9])°/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/match-second-half-2d.png` });

  // Full time: the record and the match's replay are saved, and can be watched from History.
  await panel.getByRole('button', { name: 'End half' }).click();
  await expect(board).toContainText('Full time');
  await expect.poll(() => sounds(page)).toContain('whistle:fulltime');
  await expect(panel).toContainText('Match record and replay saved', { timeout: 10_000 });
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'Match history' });
  await expect(history).toContainText('Home 1 – 0 Away');
  await history.getByRole('button', { name: '▶ Watch' }).first().click();
  await expect(page.getByRole('region', { name: 'Replay' })).toBeVisible();
  // The goal the human referee called is a marker on the timeline.
  await expect(
    page.getByRole('region', { name: 'Replay' }).getByRole('button', { name: 'Jump to Goal home' }),
  ).toHaveCount(1);
  // The scoreboard shows the recorded match: 0 – 0 at the start of the replay.
  await expect(board).toContainText('REPLAY');
  await expect(page.getByTestId('score')).toHaveText('0 – 0');
  await page.screenshot({ path: `${SHOTS}/match-replay-2d.png` });
  await page.getByRole('button', { name: 'Exit replay' }).click();
  await expect(page.getByTestId('score')).toHaveText('1 – 0');

  expect(errors).toEqual([]);
});
