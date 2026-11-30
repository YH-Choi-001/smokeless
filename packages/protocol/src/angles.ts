/**
 * Angle conventions (CLAUDE.md §4).
 *
 * - Sim-internal yaw: radians, counter-clockwise-positive about +Y when viewed from above
 *   (right-handed, Y-up world).
 * - Student-facing (Jason API): degrees, 0 = robot front, clockwise-positive, in [0, 360).
 *
 * All conversions between the two live here and nowhere else.
 */

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

/** Wraps degrees into [0, 360). */
export function wrapDeg360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r === 0 ? 0 : r; // normalises -0 to 0
}

/** Wraps radians into (-π, π]. */
export function wrapRadPi(rad: number): number {
  const twoPi = 2 * Math.PI;
  let r = rad % twoPi;
  if (r <= -Math.PI) r += twoPi;
  else if (r > Math.PI) r -= twoPi;
  return r;
}

/** Sim yaw (rad, CCW+) → student heading (deg, CW+, [0, 360)). */
export function simYawToStudentDeg(yawRad: number): number {
  return wrapDeg360(-yawRad * RAD_TO_DEG);
}

/** Student heading (deg, CW+) → sim yaw (rad, CCW+, (-π, π]). */
export function studentDegToSimYaw(deg: number): number {
  return wrapRadPi(-deg * DEG_TO_RAD);
}
