import type { MarkingColor } from '@rcj/field-specs';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RayHit {
  /** Distance from the ray origin (m). */
  distance: number;
  /** Surface normal at the hit (unit). */
  normal: Vec3;
  kind: 'robot' | 'ball' | 'static';
}

/** What the sensor models may observe about the world, for one robot (CLAUDE.md §2). */
export interface SensorWorld {
  /** Robot pose: floor position under its centre and sim yaw (rad, CCW+ about +Y). */
  pose: { x: number; y: number; z: number; yaw: number };
  ball: { x: number; y: number; z: number; radius: number; color: 'grey' | 'orange' };
  /** First hit along a ray, ignoring the observing robot itself. `dir` must be unit length. */
  castRay(origin: Vec3, dir: Vec3, maxDistance: number): RayHit | null;
  markingAt(x: number, z: number): MarkingColor;
}

/** Robot-local (x = front, z = right, y = up) → world, for a robot at `pose`. */
export function localToWorld(pose: SensorWorld['pose'], lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return { x: pose.x + c * lx + s * lz, y: pose.y + ly, z: pose.z - s * lx + c * lz };
}

/** Robot-local direction → world direction (no translation). */
export function localDirToWorld(yaw: number, lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * lx + s * lz, y: ly, z: -s * lx + c * lz };
}
