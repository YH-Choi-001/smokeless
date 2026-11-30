import { describe, expect, it } from 'vitest';
import { readIrRing } from './ir';
import { Rng } from './rng';
import type { SensorWorld } from './types';

/** Robot at the origin facing +X (sim yaw 0); open floor, nothing to occlude. */
function worldWithBallAt(bearingDeg: number, distance: number, radius = 0.021): SensorWorld {
  // Bearing is clockwise from the robot's front (+X); clockwise from above = towards +Z.
  const a = (bearingDeg * Math.PI) / 180;
  return {
    pose: { x: 0, y: 0, z: 0, yaw: 0 },
    ball: {
      x: distance * Math.cos(a),
      y: radius,
      z: distance * Math.sin(a),
      radius,
      color: 'orange',
    },
    castRay: () => null,
    markingAt: () => 'carpet',
  };
}

const read = (w: SensorWorld) => readIrRing(w, new Rng(1), new Float64Array(12));

describe('IR ring (compound eye)', () => {
  it.each([0, 15, 45, 90, 135, 180, 225, 300, 345])(
    'reports the ball bearing %i° within ±4°',
    (bearing) => {
      const r = read(worldWithBallAt(bearing, 0.6));
      const err = ((r.angle - bearing + 540) % 360) - 180;
      expect(Math.abs(err)).toBeLessThanOrEqual(4);
    },
  );

  it('numbers channels 1–12 clockwise from the front', () => {
    expect(read(worldWithBallAt(0, 0.6)).maxIdx).toBe(1);
    expect(read(worldWithBallAt(90, 0.6)).maxIdx).toBe(4);
    expect(read(worldWithBallAt(180, 0.6)).maxIdx).toBe(7);
    expect(read(worldWithBallAt(270, 0.6)).maxIdx).toBe(10);
  });

  it('matches the calibration targets (A24)', () => {
    // Ball held in the notch, ≈ 10 cm ahead of the robot centre.
    const held = read(worldWithBallAt(0, 0.1));
    expect(held.maxVal).toBe(255);
    expect(held.avgVal).toBeGreaterThan(70); // owner's sketch: "captured" when avg > 70
    expect(held.avgVal).toBeLessThan(110);
    const oneMetre = read(worldWithBallAt(0, 1.0));
    expect(oneMetre.maxVal).toBeGreaterThan(60);
    expect(oneMetre.maxVal).toBeLessThan(100);
    // Far corner of the field: still "found" (avg > 0), weak.
    const far = read(worldWithBallAt(30, 2.6));
    expect(far.maxVal).toBeGreaterThan(10);
    expect(far.maxVal).toBeLessThan(40);
    expect(far.avgVal).toBeGreaterThan(0);
    expect(far.angle).not.toBe(361);
  });

  it('is much weaker when the ball is occluded', () => {
    const clear = read(worldWithBallAt(0, 0.8));
    const blocked = read({
      ...worldWithBallAt(0, 0.8),
      castRay: () => ({ distance: 0.3, normal: { x: -1, y: 0, z: 0 }, kind: 'robot' }),
    });
    expect(blocked.maxVal).toBeLessThan(clear.maxVal - 50);
  });
});
