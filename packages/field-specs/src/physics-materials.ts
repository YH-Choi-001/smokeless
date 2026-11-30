import type { PhysicsMaterialId } from './types';

export interface PhysicsMaterial {
  friction: number;
  restitution: number;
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
};

/**
 * Ball rolling resistance on carpet, as a deceleration coefficient (a = c_rr · g).
 * Rapier has no rolling resistance, so sim-core applies it explicitly (CLAUDE.md §4).
 * ASSUMPTION(A11): 0.03 (≈0.3 m/s²); calibrate with roll-out tests on a real carpet.
 */
export const BALL_ROLLING_RESISTANCE = 0.03;

export const GRAVITY = 9.81;
