import type { BallType } from '@rcj/protocol';
import { getBallSpec, type MarkingColor, type SurfaceMaterial } from '@rcj/field-specs';

export const MARKING_COLORS: Record<MarkingColor, string> = {
  carpet: '#1f6b37',
  white: '#f4f4ee',
  black: '#121212',
};

export const SURFACE_COLORS: Record<SurfaceMaterial, string> = {
  carpet: MARKING_COLORS.carpet,
  wall: '#161616',
  'goal-yellow': '#f2c200',
  'goal-blue': '#2d7ff0', // F2026 §Goals: blue should be a brighter shade
  'goal-exterior': '#161616',
};

export function ballColor(type: BallType): string {
  return getBallSpec(type).color;
}
