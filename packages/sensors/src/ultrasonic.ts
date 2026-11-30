import { ROBOT_PROFILE } from '@rcj/field-specs';
import { SENSOR_PARAMS } from './params';
import type { Rng } from './rng';
import { localDirToWorld, localToWorld, type SensorWorld } from './types';

const P = SENSOR_PARAMS.ultrasonic;
const OFFSET = ROBOT_PROFILE.ultrasonic.offsetFromCenter;
const DEG = Math.PI / 180;

/** Facing per Jason side_t: front = 0, left = 1, right = 2, back = 3 (degrees clockwise). */
export const ULTRASONIC_FACING_DEG = [0, 270, 90, 180] as const;

/** Beam rays as (yaw offset, pitch offset) in degrees. */
const BEAM: [number, number][] = [
  [0, 0],
  [-P.yawSpreadDeg, 0],
  [P.yawSpreadDeg, 0],
  [0, -P.pitchSpreadDeg],
  [0, P.pitchSpreadDeg],
];

/** One ultrasonic measurement in cm (888 = no echo). ASSUMPTION A25. */
export function readUltrasonic(world: SensorWorld, side: number, rng: Rng): number {
  const facing = ULTRASONIC_FACING_DEG[side]! * DEG;
  const origin = localToWorld(
    world.pose,
    OFFSET * Math.cos(facing),
    P.height,
    OFFSET * Math.sin(facing),
  );
  const minIncidenceCos = Math.cos(P.maxIncidenceDeg * DEG);
  let best = Infinity;
  for (const [dYaw, dPitch] of BEAM) {
    const a = facing + dYaw * DEG;
    const p = dPitch * DEG;
    const dir = localDirToWorld(
      world.pose.yaw,
      Math.cos(p) * Math.cos(a),
      Math.sin(p),
      Math.cos(p) * Math.sin(a),
    );
    const hit = world.castRay(origin, dir, P.maxCm / 100);
    if (!hit) continue;
    if (Math.abs(hit.normal.y) > 0.7) continue; // floor / wedge: no usable echo
    const incidence = Math.abs(dir.x * hit.normal.x + dir.y * hit.normal.y + dir.z * hit.normal.z);
    if (incidence < minIncidenceCos) continue; // too oblique: the echo misses the receiver
    best = Math.min(best, hit.distance);
  }
  if (!Number.isFinite(best)) return 888;
  const cm = Math.round(best * 100 + rng.gaussian(P.noiseSigmaCm));
  return Math.max(P.minCm, Math.min(P.maxCm, cm));
}
