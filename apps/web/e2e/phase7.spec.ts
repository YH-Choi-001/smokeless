import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

async function simTime(page: Page): Promise<number> {
  const text = await page.getByText(/t = [\d.]+ s/).textContent();
  return Number(/t = ([\d.]+)/.exec(text ?? '')?.[1] ?? NaN);
}

async function download(page: Page, click: () => Promise<void>): Promise<unknown> {
  const pending = page.waitForEvent('download');
  await click();
  const file = await (await pending).path();
  return JSON.parse(await readFile(file, 'utf8')) as unknown;
}

test('camera presets, replay of the session, workspace export/import, match history', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();

  // Run with no robot on the field and give the ball something to do.
  await page.getByLabel('Deploy robot 1').uncheck();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('button', { name: '→ Yellow' }).click();
  await expect.poll(() => simTime(page), { timeout: 15_000 }).toBeGreaterThan(3);

  // Camera presets (3D).
  const camera = page.getByRole('group', { name: 'Camera' });
  await camera.getByRole('button', { name: 'Top' }).click();
  await expect(camera.getByRole('button', { name: 'Top' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/camera-top.png` });
  await camera.getByRole('button', { name: 'Yellow end' }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/camera-yellow-end.png` });
  await camera.getByRole('button', { name: 'Ball' }).click();

  // Instant replay: pauses the simulation and plays the last 10 s.
  await page.getByRole('button', { name: 'Last 10 s' }).click();
  const bar = page.getByRole('region', { name: 'Replay' });
  await expect(bar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  const time = bar.getByTestId('replay-time');
  const first = await time.textContent();
  await expect(time).not.toHaveText(first ?? '', { timeout: 5_000 }); // it plays
  await page.screenshot({ path: `${SHOTS}/replay.png` });
  // Scrub to the start.
  await bar.getByRole('button', { name: 'Pause' }).click();
  await bar.getByLabel('Replay position').fill('0');
  await expect(time).toHaveText(/^0:00 \//);
  // Save it as a file.
  const replay = (await download(page, () =>
    bar.getByRole('button', { name: 'Save ⤓' }).click(),
  )) as { kind: string; frameCount: number; frames: string };
  expect(replay.kind).toBe('rcj-replay');
  expect(replay.frameCount).toBeGreaterThan(30);
  expect(replay.frames.length).toBeGreaterThan(1000);
  await bar.getByRole('button', { name: 'Exit replay' }).click();
  await expect(bar).toHaveCount(0);

  // Workspace export → edit → import.
  const ws = (await download(page, () =>
    page.getByRole('button', { name: 'Export', exact: true }).click(),
  )) as { kind: string; sketches: string[]; deployed: boolean[]; simConfig: object };
  expect(ws.kind).toBe('rcj-workspace');
  expect(ws.sketches).toHaveLength(4);
  const edited = {
    ...ws,
    simConfig: { ...ws.simConfig, fieldEdition: '2018', ruleSet: '2018' },
    deployed: [false, true, false, false],
    sketches: ws.sketches.map((s, i) => (i === 1 ? `${s}\n// imported\n` : s)),
  };
  await page.getByLabel('Import workspace file').setInputFiles({
    name: 'workspace.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(edited)),
  });
  await expect(page.getByLabel('Files status')).toContainText('Imported workspace.json');
  await expect(
    page.getByRole('group', { name: 'Field edition' }).getByRole('button', { name: '2018' }),
  ).toHaveAttribute('aria-pressed', 'true');
  // R2 is on the field with edited (uncompiled) code: the compile gate holds the simulation.
  await expect(page.getByLabel('Simulation status')).toContainText('R2 needs compiling');
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();

  // A file that is not a workspace is refused with a reason.
  await page.getByLabel('Import workspace file').setInputFiles({
    name: 'nope.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ kind: 'rcj-workspace', schemaVersion: 1 })),
  });
  await expect(page.getByLabel('Files status')).toContainText('nope.json is not a workspace file');

  // Match history opens (empty or not) and closes.
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'Match history' });
  await expect(history).toBeVisible();
  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toHaveCount(0);

  expect(errors).toEqual([]);
});
