import type { BallType } from '@rcj/protocol';

export interface BallSpec {
  type: BallType;
  label: string;
  diameter: number;
  mass: number;
  /** Render colour (sRGB hex). */
  color: string;
  /**
   * Rolling resistance on carpet as a deceleration coefficient (a = c_rr · g). Rapier has none,
   * so sim-core applies it explicitly (CLAUDE.md §4). ASSUMPTION(A11): the smaller ball sinks
   * relatively deeper into the carpet pile, so it decays faster. Must stay below
   * MAX_ROLLING_RESISTANCE so the wedge still returns the ball.
   */
  rollingResistance: number;
  /** IR emission pattern; consumed by the IR sensor model (phase 4). */
  modulation: 'stepped-1200hz' | 'burst-1200hz';
}

export const BALLS: Record<BallType, BallSpec> = {
  'large-ir': {
    type: 'large-ir',
    label: 'Large IR ball (74 mm, grey)',
    diameter: 0.074, // ball_specification.adoc §Diameter: 74mm
    mass: 0.1, // ASSUMPTION(A1): owner decision, 100 g
    rollingResistance: 0.08, // ASSUMPTION(A11): ≈ 0.78 m/s²
    color: '#9a9ea3',
    modulation: 'stepped-1200hz', // ball_specification.adoc §Modulation
  },
  'golf-ir': {
    type: 'golf-ir',
    label: 'IR golf ball (42 mm, orange)',
    diameter: 0.042, // 2026 rules §3.8.1: 42 mm diameter
    mass: 0.058, // ASSUMPTION(A2): owner decision, ~58 g
    rollingResistance: 0.1, // ASSUMPTION(A11): ≈ 0.98 m/s²
    color: '#ff7a1a',
    modulation: 'burst-1200hz', // robocup-junior/ir-golf-ball README
  },
};

export function getBallSpec(type: BallType): BallSpec {
  return BALLS[type];
}
