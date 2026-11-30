import { ROBOT_PROFILE } from '@rcj/field-specs';
import { SENSOR_PARAMS } from './params';
import type { Rng } from './rng';
import { localDirToWorld, localToWorld, type SensorWorld } from './types';

const P = SENSOR_PARAMS.ir;
const COUNT = ROBOT_PROFILE.irRing.count;
const RADIUS = ROBOT_PROFILE.irRing.circleDiameter / 2;
/** Diode i (channel i + 1) faces 30°·i clockwise from the front (Jason get_ir_max_idx diagram). */
const ANGLES = Array.from({ length: COUNT }, (_, i) => (2 * Math.PI * i) / COUNT);

export interface IrReading {
  channels: Float64Array; // 12 values, 0–255
  maxVal: number;
  avgVal: number;
  maxIdx: number; // 1–12
  angle: number; // 0–359, 361 = no ball
}

/** Compound-eye IR ring (ASSUMPTION A24). */
export function readIrRing(
  world: SensorWorld,
  rng: Rng,
  out: Float64Array,
  params: typeof P = P,
): IrReading {
  const { pose, ball } = world;
  for (let i = 0; i < COUNT; i++) {
    const a = ANGLES[i]!;
    const diode = localToWorld(pose, RADIUS * Math.cos(a), params.height, RADIUS * Math.sin(a));
    const axis = localDirToWorld(pose.yaw, Math.cos(a), 0, Math.sin(a));
    const vx = ball.x - diode.x;
    const vy = ball.y - diode.y;
    const vz = ball.z - diode.z;
    const d = Math.hypot(vx, vy, vz);
    // The ball is an extended source: up close it fills much of the diode's view, so use the
    // angle to its nearest edge rather than to its centre.
    const alpha = Math.acos(
      Math.max(-1, Math.min(1, (vx * axis.x + vy * axis.y + vz * axis.z) / d)),
    );
    const edgeAlpha = Math.max(0, alpha - Math.asin(Math.min(1, ball.radius / d)));
    if (edgeAlpha >= Math.PI / 2) {
      out[i] = 0;
      continue;
    }
    let lobe = Math.pow(Math.cos(edgeAlpha), params.lobeExponent);
    const dir = { x: vx / d, y: vy / d, z: vz / d };
    const blocker = world.castRay(diode, dir, Math.max(0, d - ball.radius - 0.002));
    if (blocker) lobe *= params.occludedFactor;
    const value =
      params.valueAt1m +
      params.gain * (Math.log(lobe) - 2 * Math.log(d)) +
      rng.gaussian(params.noiseSigma);
    out[i] = Math.max(0, Math.min(255, Math.round(value)));
  }

  let max = 0;
  let maxIdx = 0;
  let sum = 0;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < COUNT; i++) {
    const v = out[i]!;
    sum += v;
    if (v > max) {
      max = v;
      maxIdx = i;
    }
    sx += v * Math.cos(ANGLES[i]!);
    sz += v * Math.sin(ANGLES[i]!);
  }
  const angle = max === 0 ? 361 : (Math.round((Math.atan2(sz, sx) * 180) / Math.PI) + 360) % 360;
  return { channels: out, maxVal: max, avgVal: Math.round(sum / COUNT), maxIdx: maxIdx + 1, angle };
}
