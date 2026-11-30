import { ROBOT_PROFILE } from '@rcj/field-specs';
import { SENSOR_PARAMS } from './params';
import type { Rng } from './rng';
import { localToWorld, type SensorWorld } from './types';

const P = SENSOR_PARAMS.grayscale;
const COUNT = ROBOT_PROFILE.grayscale.count;
const RADIUS = ROBOT_PROFILE.grayscale.circleDiameter / 2;
const FOOTPRINT: [number, number][] = [
  [0, 0],
  [P.footprintRadius, 0],
  [-P.footprintRadius, 0],
  [0, P.footprintRadius],
  [0, -P.footprintRadius],
];

/** Per-sensor calibration spread, fixed for a robot's lifetime. */
export interface GrayscaleCalibration {
  offset: Float64Array;
  gain: Float64Array;
}

export function makeGrayscaleCalibration(rng: Rng): GrayscaleCalibration {
  const offset = new Float64Array(COUNT);
  const gain = new Float64Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    offset[i] = rng.gaussian(P.offsetSigma);
    gain[i] = 1 + rng.gaussian(P.gainSigma);
  }
  return { offset, gain };
}

/** Sensor k sits at 11.25°·k clockwise from the front (owner spec: channel 0 = front). */
export function grayscalePosition(k: number): { x: number; z: number } {
  const a = (2 * Math.PI * k) / COUNT;
  return { x: RADIUS * Math.cos(a), z: RADIUS * Math.sin(a) };
}

/** Reads all 32 grayscale sensors into `out` (10-bit, 0–1023). ASSUMPTION A27. */
export function readGrayscale(
  world: SensorWorld,
  cal: GrayscaleCalibration,
  rng: Rng,
  out: Float64Array,
): void {
  const { ball } = world;
  const ballR2 = (0.8 * ball.radius) ** 2;
  for (let k = 0; k < COUNT; k++) {
    const pos = grayscalePosition(k);
    const c = localToWorld(world.pose, pos.x, 0, pos.z);
    let sum = 0;
    for (const [dx, dz] of FOOTPRINT) {
      const x = c.x + dx;
      const z = c.z + dz;
      const bx = x - ball.x;
      const bz = z - ball.z;
      sum +=
        bx * bx + bz * bz < ballR2
          ? P.ballReflectance[ball.color]
          : P.reflectance[world.markingAt(x, z)];
    }
    const raw =
      cal.offset[k]! + cal.gain[k]! * (sum / FOOTPRINT.length) + rng.gaussian(P.noiseSigma);
    out[k] = Math.max(0, Math.min(1023, Math.round(raw)));
  }
}
