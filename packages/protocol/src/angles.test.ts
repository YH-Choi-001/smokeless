import { describe, expect, it } from 'vitest';
import { simYawToStudentDeg, studentDegToSimYaw, wrapDeg360, wrapRadPi } from './angles';

describe('angle conventions', () => {
  it('wraps degrees into [0, 360)', () => {
    expect(wrapDeg360(0)).toBe(0);
    expect(wrapDeg360(-0)).toBe(0);
    expect(wrapDeg360(360)).toBe(0);
    expect(wrapDeg360(-90)).toBe(270);
    expect(wrapDeg360(725)).toBe(5);
  });

  it('wraps radians into (-π, π]', () => {
    expect(wrapRadPi(Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapRadPi(-Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapRadPi((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2);
  });

  it('maps CCW sim yaw to CW student heading', () => {
    // Turning the robot 90° clockwise (seen from above) is yaw = -π/2 in the sim.
    expect(simYawToStudentDeg(-Math.PI / 2)).toBeCloseTo(90);
    expect(simYawToStudentDeg(Math.PI / 2)).toBeCloseTo(270);
    expect(studentDegToSimYaw(90)).toBeCloseTo(-Math.PI / 2);
  });

  it('round-trips', () => {
    for (const deg of [0, 1, 45, 179, 180, 181, 270, 359]) {
      expect(simYawToStudentDeg(studentDegToSimYaw(deg))).toBeCloseTo(deg, 9);
    }
  });
});
