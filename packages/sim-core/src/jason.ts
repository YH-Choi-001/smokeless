import type { MotorSpeeds } from '@rcj/protocol';

/**
 * TypeScript mirror of the Jason library's motion maths (docs/robot-api.md §2.1), including
 * its integer truncation and per-motor clamping. Used by the keyboard test driver and tests;
 * the C++ facade (phase 3) must produce identical outputs.
 */

const DEG_TO_RAD = Math.PI / 180;

/** Jason `set_motor_spd` clamp: [−255, 255] after int16 conversion. */
export function clampMotor(spd: number): number {
  return Math.max(-255, Math.min(255, Math.trunc(spd)));
}

function assemble(lfLinear: number, rfLinear: number, rotation: number): MotorSpeeds {
  const rot = Math.trunc(rotation);
  return [
    clampMotor(lfLinear + rot), // LF
    clampMotor(rfLinear + rot), // RF
    clampMotor(-lfLinear + rot), // RB
    clampMotor(-rfLinear + rot), // LB
  ];
}

/** Jason `rect_ctrl(spd_x, spd_y, rotation)`: x = right, y = front, rotation > 0 = clockwise. */
export function jasonRectCtrl(spdX: number, spdY: number, rotation: number): MotorSpeeds {
  const x = Math.trunc(spdX);
  const y = Math.trunc(spdY);
  return assemble(Math.trunc((x + y) * 0.707), Math.trunc((x - y) * 0.707), rotation);
}

/** Jason `polar_ctrl(angle, spd, rotation)`: angle in degrees clockwise from front. */
export function jasonPolarCtrl(angleDeg: number, spd: number, rotation: number): MotorSpeeds {
  const s = Math.max(-255, Math.min(255, Math.trunc(spd)));
  const a = Math.trunc(angleDeg);
  return assemble(
    Math.trunc(Math.sin((a + 45) * DEG_TO_RAD) * s),
    Math.trunc(Math.sin((a - 45) * DEG_TO_RAD) * s),
    rotation,
  );
}
