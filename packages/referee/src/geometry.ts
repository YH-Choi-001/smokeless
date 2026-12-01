import { ROBOT_PROFILE, neutralSpots, type FieldSpec, type Point2 } from '@rcj/field-specs';
import type { GoalColor } from '@rcj/protocol';

export const ROBOT_RADIUS = ROBOT_PROFILE.diameter / 2;

/** x side (+1 / −1) of a goal colour. */
export function goalSide(spec: FieldSpec, goal: GoalColor): 1 | -1 {
  return goal === 'yellow' ? spec.yellowGoalSide : spec.yellowGoalSide === 1 ? -1 : 1;
}

/** Signed distance from (x, z) to an axis-aligned rounded rectangle (negative inside). */
function roundedRectSdf(
  x: number,
  z: number,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  r: number,
): number {
  const qx = Math.abs(x - cx) - (hx - r);
  const qz = Math.abs(z - cz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/** Signed distance from (x, z) to the penalty area at the `side` end (line included). */
export function penaltyAreaSdf(spec: FieldSpec, side: 1 | -1, x: number, z: number): number {
  const { depth, width, cornerRadius } = spec.penaltyArea;
  const gl = spec.playLength / 2;
  return roundedRectSdf(x, z, side * (gl - depth / 2), 0, depth / 2, width / 2, cornerRadius);
}

/** At least partially inside the penalty area. */
export function diskPartlyInPenalty(
  spec: FieldSpec,
  side: 1 | -1,
  x: number,
  z: number,
  r = ROBOT_RADIUS,
): boolean {
  return penaltyAreaSdf(spec, side, x, z) < r;
}

/** Completely inside the penalty area. */
export function diskFullyInPenalty(
  spec: FieldSpec,
  side: 1 | -1,
  x: number,
  z: number,
  r = ROBOT_RADIUS,
): boolean {
  return penaltyAreaSdf(spec, side, x, z) <= -r;
}

/** The whole disc is beyond the white line (outside the playing field). R2018 §1.10. */
export function diskBeyondLine(spec: FieldSpec, x: number, z: number, r = ROBOT_RADIUS): boolean {
  return roundedRectSdf(x, z, 0, 0, spec.playLength / 2, spec.playWidth / 2, 0) > r;
}

/** Touching a field wall. 2026 §2.8.1. */
export function diskTouchesWall(
  spec: FieldSpec,
  x: number,
  z: number,
  margin: number,
  r = ROBOT_RADIUS,
): boolean {
  const hx = spec.playLength / 2 + spec.outerArea;
  const hz = spec.playWidth / 2 + spec.outerArea;
  return Math.abs(x) + r >= hx - margin || Math.abs(z) + r >= hz - margin;
}

/**
 * Unit directions from a disc (the ball) towards each field wall it touches. The end walls are
 * open across the goal mouth. Used to see a ball pinned against a wall by a robot.
 */
export function wallsTouchingDisc(
  spec: FieldSpec,
  x: number,
  z: number,
  r: number,
  margin: number,
): Point2[] {
  const hx = spec.playLength / 2 + spec.outerArea;
  const hz = spec.playWidth / 2 + spec.outerArea;
  const out: Point2[] = [];
  if (Math.abs(x) + r >= hx - margin && Math.abs(z) >= spec.goal.innerWidth / 2)
    out.push({ x: Math.sign(x), z: 0 });
  if (Math.abs(z) + r >= hz - margin) out.push({ x: 0, z: Math.sign(z) });
  return out;
}

/** Point inside the playing field (to the outer edge of the white line). */
export function inPlayingField(spec: FieldSpec, x: number, z: number): boolean {
  return Math.abs(x) <= spec.playLength / 2 && Math.abs(z) <= spec.playWidth / 2;
}

/**
 * The ball is behind a goal: past the goal's back panel, within the goal's outer width. The goal
 * blocks it from the field, so no robot can reach it (2018 "out of reach", owner 2026-12-01).
 */
export function ballBehindGoal(spec: FieldSpec, x: number, z: number): boolean {
  const { goal } = spec;
  return (
    Math.abs(x) >= spec.playLength / 2 + goal.innerDepth + goal.panelThickness &&
    Math.abs(z) <= goal.innerWidth / 2 + goal.panelThickness
  );
}

/** Part of the robot is past the goal line inside the goal mouth (R2018 §3.5: "enters the goal"). */
export function diskInGoalMouth(spec: FieldSpec, x: number, z: number, r = ROBOT_RADIUS): boolean {
  return Math.abs(x) + r > spec.playLength / 2 + 0.005 && Math.abs(z) < spec.goal.innerWidth / 2;
}

/** Moves a disc that left the field back inside it, `nudge` from the edge (pushed-out waiver). */
export function backInside(
  spec: FieldSpec,
  x: number,
  z: number,
  nudge: number,
  r = ROBOT_RADIUS,
): Point2 {
  const lx = spec.playLength / 2 - r - nudge;
  const lz = spec.playWidth / 2 - r - nudge;
  return { x: Math.max(-lx, Math.min(lx, x)), z: Math.max(-lz, Math.min(lz, z)) };
}

export interface Occupant {
  x: number;
  z: number;
}

/** Neutral spots not occupied by any of `occupants` (robot centres, the ball). */
export function freeSpots(spec: FieldSpec, occupants: Occupant[], clearance: number): Point2[] {
  return neutralSpots(spec).filter((s) =>
    occupants.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > clearance),
  );
}

/** The free spot nearest to / furthest from a point; falls back to all spots if none is free. */
export function pickSpot(
  spec: FieldSpec,
  occupants: Occupant[],
  clearance: number,
  from: Point2,
  which: 'nearest' | 'furthest',
  exclude?: Point2,
): Point2 {
  let spots = freeSpots(spec, occupants, clearance);
  if (exclude) spots = spots.filter((s) => Math.hypot(s.x - exclude.x, s.z - exclude.z) > 1e-6);
  if (spots.length === 0) spots = neutralSpots(spec);
  const d = (s: Point2) => Math.hypot(s.x - from.x, s.z - from.z);
  return spots.reduce((best, s) =>
    (which === 'nearest' ? d(s) < d(best) : d(s) > d(best)) ? s : best,
  );
}
