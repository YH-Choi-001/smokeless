import type { BallType } from '@rcj/protocol';

export interface BallSpec {
  type: BallType;
  label: string;
  diameter: number;
  mass: number;
  /** Render colour (sRGB hex). */
  color: string;
  /** IR emission pattern; consumed by the IR sensor model (phase 4). */
  modulation: 'stepped-1200hz' | 'burst-1200hz';
}

export const BALLS: Record<BallType, BallSpec> = {
  'large-ir': {
    type: 'large-ir',
    label: 'Large IR ball (74 mm, grey)',
    diameter: 0.074, // ball_specification.adoc §Diameter: 74mm
    mass: 0.1, // ASSUMPTION(A1): owner decision, 100 g
    color: '#9a9ea3',
    modulation: 'stepped-1200hz', // ball_specification.adoc §Modulation
  },
  'golf-ir': {
    type: 'golf-ir',
    label: 'IR golf ball (42 mm, orange)',
    diameter: 0.042, // 2026 rules §3.8.1: 42 mm diameter
    mass: 0.058, // ASSUMPTION(A2): owner decision, ~58 g
    color: '#ff7a1a',
    modulation: 'burst-1200hz', // robocup-junior/ir-golf-ball README
  },
};

export function getBallSpec(type: BallType): BallSpec {
  return BALLS[type];
}
