import { ROBOT_SLOTS } from './robot';

/**
 * Flat Float32Array snapshot layout posted from the sim worker to the renderer
 * (transferable, no per-field objects). Extend by appending; bump SNAPSHOT_VERSION.
 */
export const SNAPSHOT_VERSION = 2;

export const SnapshotIndex = {
  simTime: 0,
  stepIndex: 1,
  ballPos: 2, // x, y, z
  ballQuat: 5, // x, y, z, w
  ballLinVel: 9, // x, y, z
  robots: 12, // ROBOT_SLOTS × ROBOT_STRIDE
} as const;

/** Per-robot fields, relative to the slot's base offset. */
export const RobotField = {
  present: 0, // 1 if deployed
  x: 1,
  y: 2,
  z: 3,
  yaw: 4, // sim yaw (rad)
  kicker: 5, // plunger extension 0..1
  dribbler: 6, // drum speed 0..1
  speed: 7, // horizontal speed (m/s)
} as const;

export const ROBOT_STRIDE = 8;

export const SNAPSHOT_LENGTH = SnapshotIndex.robots + ROBOT_SLOTS * ROBOT_STRIDE;

export function robotOffset(slot: number): number {
  return SnapshotIndex.robots + slot * ROBOT_STRIDE;
}

export interface BallState {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
  linvel: { x: number; y: number; z: number };
}

export function readBallState(s: Float32Array): BallState {
  const p = SnapshotIndex.ballPos;
  const q = SnapshotIndex.ballQuat;
  const v = SnapshotIndex.ballLinVel;
  return {
    position: { x: s[p]!, y: s[p + 1]!, z: s[p + 2]! },
    rotation: { x: s[q]!, y: s[q + 1]!, z: s[q + 2]!, w: s[q + 3]! },
    linvel: { x: s[v]!, y: s[v + 1]!, z: s[v + 2]! },
  };
}
