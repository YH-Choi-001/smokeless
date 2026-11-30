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
  /**
   * Speed-proportional carpet loss k (1/s): total rolling deceleration is
   * a = rollingResistance · g + rollingDrag · v. ASSUMPTION(A11): the pile absorbs more energy
   * from a fast ball, so hard hits die out quickly while slow rolls (and the wedge) behave as
   * with the constant term alone.
   */
  rollingDrag: number;
  /**
   * Coefficient of restitution of a ball↔robot-bumper impact. ASSUMPTION(A10). Governs how far
   * a ball bounces ahead of a robot that bumps it without carrying it.
   */
  robotRestitution: number;
  /** IR emission pattern; consumed by the IR sensor model (phase 4). */
  modulation: 'stepped-1200hz' | 'burst-1200hz';
}

export const BALLS: Record<BallType, BallSpec> = {
  'large-ir': {
    type: 'large-ir',
    label: 'Large IR ball (74 mm, grey)',
    diameter: 0.074, // ball_specification.adoc §Diameter: 74mm
    mass: 0.1, // ASSUMPTION(A1): owner decision, 100 g
    // ASSUMPTION(A11): calibrated so a full-speed (2.57 m/s) robot that hits the resting ball and
    // brakes leaves it ≈ 20 cm ahead of its hull (owner observation, 2026-11-30).
    rollingResistance: 0.06, // ≈ 0.59 m/s² at low speed
    rollingDrag: 3.7,
    robotRestitution: 0.4, // ASSUMPTION(A10)
    color: '#9a9ea3',
    modulation: 'stepped-1200hz', // ball_specification.adoc §Modulation
  },
  'golf-ir': {
    type: 'golf-ir',
    label: 'IR golf ball (42 mm, orange)',
    diameter: 0.042, // 2026 rules §3.8.1: 42 mm diameter
    mass: 0.058, // ASSUMPTION(A2): owner decision, ~58 g
    // ASSUMPTION(A11): same calibration, ≈ 120 cm ahead of the hull (owner observation).
    rollingResistance: 0.1, // ≈ 0.98 m/s² at low speed
    rollingDrag: 0.6,
    robotRestitution: 0.4, // ASSUMPTION(A10)
    color: '#ff7a1a',
    modulation: 'burst-1200hz', // robocup-junior/ir-golf-ball README
  },
};

export function getBallSpec(type: BallType): BallSpec {
  return BALLS[type];
}
