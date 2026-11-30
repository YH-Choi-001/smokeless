import { GRAVITY } from '@rcj/field-specs';
import { defaultSimConfig, type BallType, type FieldEdition } from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { SimWorld } from './world';

const editions: FieldEdition[] = ['2018', '2026'];
const balls: BallType[] = ['large-ir', 'golf-ir'];
const combos = editions.flatMap((edition) => balls.map((ball) => ({ edition, ball })));

function make(edition: FieldEdition = '2026', ball?: BallType): Promise<SimWorld> {
  return SimWorld.create(
    defaultSimConfig({ fieldEdition: edition, ...(ball ? { ballType: ball } : {}) }),
  );
}

const steps = (w: SimWorld, seconds: number) => Math.round(seconds / w.dt);

describe('SimWorld', () => {
  it('keeps a ball resting at the centre spot', async () => {
    const w = await make();
    w.stepMany(steps(w, 1));
    const p = w.ballPosition();
    expect(Math.abs(p.x)).toBeLessThan(1e-4);
    expect(Math.abs(p.z)).toBeLessThan(1e-4);
    expect(p.y).toBeCloseTo(w.ballRadius, 3);
    w.dispose();
  });

  it.each(balls)('stops a rolling %s ball where its rolling resistance predicts', async (ball) => {
    const w = await make('2026', ball);
    const v0 = 1.0;
    w.setBallVelocity(0, v0);
    w.stepMany(steps(w, 4));
    const v = w.ballVelocity();
    expect(Math.hypot(v.x, v.z)).toBeLessThan(0.005);
    // A launched (non-spinning) solid sphere slides until rolling at 5/7 · v0, then decelerates
    // at c_rr · g. Allow some slack for the short sliding phase.
    const vRoll = (5 / 7) * v0;
    // Stopping distance under a = c·g + k·v (A11): v/k − (c·g/k²)·ln(1 + k·v/(c·g)).
    const cg = w.ball.rollingResistance * GRAVITY;
    const k = w.ball.rollingDrag;
    const expected =
      k > 0
        ? vRoll / k - (cg / (k * k)) * Math.log(1 + (k * vRoll) / cg)
        : (vRoll * vRoll) / (2 * cg);
    const travelled = w.ballPosition().z;
    expect(travelled).toBeGreaterThan(0.85 * expected);
    expect(travelled).toBeLessThan(1.25 * expected + 0.02);
    w.dispose();
  });

  it.each(combos)(
    'detects a shot hitting each goal back wall ($edition, $ball)',
    async ({ edition, ball }) => {
      const w = await make(edition, ball);
      const gl = w.field.spec.playLength / 2;
      for (const [side, goal] of [
        [1, 'yellow'],
        [-1, 'blue'],
      ] as const) {
        w.placeBall(side * (gl - 0.3), 0);
        w.setBallVelocity(side * 5, 0);
        const events = w.stepMany(steps(w, 1));
        expect(events.map((e) => e.kind === 'ballTouchedGoalBack' && e.goal)).toContain(goal);
      }
      w.dispose();
    },
  );

  it.each(editions)(
    'CCD: a 12 m/s shot does not tunnel through the goal back (%s)',
    async (edition) => {
      const w = await make(edition, 'golf-ir');
      const gl = w.field.spec.playLength / 2;
      w.placeBall(gl - 0.5, 0);
      w.setBallVelocity(12, 0);
      let maxX = -Infinity;
      let hit = false;
      for (let i = 0; i < steps(w, 0.5); i++) {
        if (w.step().some((e) => e.kind === 'ballTouchedGoalBack')) hit = true;
        maxX = Math.max(maxX, w.ballPosition().x);
      }
      expect(hit).toBe(true);
      expect(maxX).toBeLessThan(w.field.innerLength / 2);
      w.dispose();
    },
  );

  it.each(combos)(
    'wedge rolls a ball in the outer area back towards the field ($edition, $ball)',
    async ({ edition, ball }) => {
      const w = await make(edition, ball);
      const hz = w.field.innerWidth / 2;
      w.placeBall(0.2, hz - w.ballRadius - 0.005);
      const z0 = w.ballPosition().z;
      w.stepMany(steps(w, 3));
      expect(w.ballPosition().z).toBeLessThan(z0 - 0.04);
      w.dispose();
    },
  );

  it.each(editions)(
    'bounces the ball off the side wall without tunnelling (%s)',
    async (edition) => {
      const w = await make(edition);
      const hz = w.field.innerWidth / 2;
      w.placeBall(0, hz - 0.35);
      w.setBallVelocity(0, 4);
      let maxZ = -Infinity;
      let reversed = false;
      for (let i = 0; i < steps(w, 2); i++) {
        w.step();
        maxZ = Math.max(maxZ, w.ballPosition().z);
        if (w.ballVelocity().z < -0.1) reversed = true;
      }
      expect(reversed).toBe(true);
      expect(maxZ).toBeLessThan(hz);
      w.dispose();
    },
  );

  it('is deterministic: identical inputs give bit-identical snapshots', async () => {
    const run = async () => {
      const w = await make('2018', 'large-ir');
      w.setBallVelocity(1.7, 0.9);
      const snaps: number[] = [];
      for (let i = 0; i < 5; i++) {
        w.stepMany(400);
        snaps.push(...w.writeSnapshot());
      }
      w.dispose();
      return snaps;
    };
    expect(await run()).toEqual(await run());
  });
});
