import type { PhysicsMaterialId } from './types';

export interface PhysicsMaterial {
  friction: number;
  restitution: number;
  /** How Rapier combines this collider's friction with the other's (default: average). */
  frictionCombine?: 'average' | 'min';
}

/**
 * Contact materials. None of these are specified by the rules.
 * ASSUMPTION(A10): initial guesses, to be calibrated against real-field measurements.
 * Rapier combines per-collider coefficients by averaging.
 */
export const PHYSICS_MATERIALS: Record<PhysicsMaterialId, PhysicsMaterial> = {
  carpet: { friction: 0.9, restitution: 0.1 },
  wall: { friction: 0.3, restitution: 0.6 }, // matte-painted wood
  goal: { friction: 0.3, restitution: 0.5 },
  ball: { friction: 0.5, restitution: 0.6 },
  robot: { friction: 0.4, restitution: 0.2 }, // bumper
  // Robot floor-contact layer: frictionless so only the wheel model (sim-core) propels it.
  skid: { friction: 0, restitution: 0, frictionCombine: 'min' },
  // Dribbler drum: Rapier friction off; sim-core applies the moving-surface friction itself.
  drum: { friction: 0, restitution: 0.1, frictionCombine: 'min' },
};

/**
 * Upper bound for a ball's carpet rolling-resistance coefficient (BallSpec.rollingResistance):
 * the wedge (10 cm base, 2 cm rise) must still roll a resting ball back into play, i.e.
 * c_rr · g < (5/7) · g · sin θ for a rolling solid sphere.
 */
export const MAX_ROLLING_RESISTANCE = (5 / 7) * Math.sin(Math.atan2(0.02, 0.1));

export const GRAVITY = 9.81;
