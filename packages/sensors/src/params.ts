/**
 * Sensor model parameters. None are specified by the rules; owner-specified placement is in
 * @rcj/field-specs ROBOT_PROFILE. Assumption ids refer to docs/assumptions.md.
 */
export const SENSOR_PARAMS = {
  ir: {
    // ASSUMPTION(A24): compound-eye photodiodes 3.5 cm above the floor, cos² angular lobe measured
    // to the ball's nearest edge (an extended source up close), log-like response (the pulsed
    // ball's stepped intensities make pulse width ∝ log intensity):
    //   value = V1 + G·ln(lobe · occlusion / d²)  (d in m), clamped to 0–255.
    // Calibrated to the owner's sketch thresholds: a held ball reads avg ≈ 78–88 (> 70 =
    // "captured") / max ≈ 255; a ball 1 m ahead max ≈ 84; 2.6 m away max ≈ 24 ("found").
    height: 0.035,
    lobeExponent: 2,
    valueAt1m: 80,
    gain: 30,
    occludedFactor: 0.05,
    noiseSigma: 1.5,
    updatePeriodUs: 5_000,
  },
  ultrasonic: {
    // ASSUMPTION(A25): transducers 10 cm high; beam modelled as 5 rays (centre, ±10° yaw,
    // ±6° pitch); echoes need incidence < 50° and come from non-horizontal surfaces (no floor);
    // 30 Hz measurements, 0.5 cm noise, 2–400 cm, 888 when no echo or disabled.
    height: 0.1,
    yawSpreadDeg: 10,
    pitchSpreadDeg: 6,
    maxIncidenceDeg: 50,
    minCm: 2,
    maxCm: 400,
    noiseSigmaCm: 0.5,
    updatePeriodUs: 33_333,
  },
  mpu: {
    // ASSUMPTION(A26): DMP yaw at 100 Hz, relative to power-on, 0.1° noise, constant bias
    // drift drawn per robot from N(0, 0.01 °/s) (≈ 0.6°/min).
    noiseSigmaDeg: 0.1,
    driftSigmaDegPerS: 0.01,
    updatePeriodUs: 10_000,
  },
  grayscale: {
    // ASSUMPTION(A27): 10-bit readings of the floor under a 4 mm footprint.
    reflectance: { carpet: 300, white: 820, black: 120 },
    ballReflectance: { grey: 450, orange: 600 },
    footprintRadius: 0.004,
    offsetSigma: 20,
    gainSigma: 0.03,
    noiseSigma: 6,
  },
} as const;
