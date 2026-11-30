/**
 * Fixed robot hardware profile (docs/robot-api.md §1). Not used until phase 2.
 */
export const ROBOT_PROFILE = {
  diameter: 0.21, // owner spec
  height: 0.17, // owner spec, excluding handle
  mass: 1.05, // owner spec
  wheel: {
    diameter: 0.05, // owner spec
    /** Mounting angles, degrees clockwise from front (LF, RF, RB, LB). */
    mountAnglesDeg: [315, 45, 135, 225] as const,
  },
  motor: {
    model: 'Chihai CHR-GM25-370 12V 1:20',
    noLoadRpm: 980, // docs/hardware/chr-gm25-370: 12 V, 1:20 no-load speed
    torqueCapNm: 0.8, // docs/hardware/chr-gm25-370: gearbox max allowable load 8.0 kg·cm
  },
  grayscale: { count: 32, circleDiameter: 0.16 }, // owner spec
  irRing: { count: 12, circleDiameter: 0.12 }, // owner spec
  ultrasonic: { count: 4, offsetFromCenter: 0.07, maxRangeCm: 400 }, // owner spec
} as const;

/** Max wheel rim speed at |spd| = 255 under the ideal linear motor model (A8). */
export function wheelMaxSpeed(): number {
  return (ROBOT_PROFILE.motor.noLoadRpm * Math.PI * ROBOT_PROFILE.wheel.diameter) / 60;
}
