/**
 * Flat Float32Array snapshot layout posted from the sim worker to the renderer
 * (transferable, no per-field objects). Extend by appending; bump SNAPSHOT_VERSION.
 */
export const SNAPSHOT_VERSION = 1;

export const SnapshotIndex = {
  simTime: 0,
  stepIndex: 1,
  ballPos: 2, // x, y, z
  ballQuat: 5, // x, y, z, w
  ballLinVel: 9, // x, y, z
} as const;

export const SNAPSHOT_LENGTH = 12;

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
