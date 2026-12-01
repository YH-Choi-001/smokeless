import { SensorFrame } from '@rcj/protocol';
import { makeGrayscaleCalibration, readGrayscale, type GrayscaleCalibration } from './grayscale';
import { readIrRing } from './ir';
import { SENSOR_PARAMS } from './params';
import { Rng, deriveSeed } from './rng';
import type { SensorWorld } from './types';
import { readUltrasonic } from './ultrasonic';

/**
 * All sensors of one robot. `update()` is called once per physics step; each sensor samples at
 * its own rate and holds its value in between, so what a program reads depends only on sim time,
 * never on how often it polls (deterministic).
 */
export class SensorSuite {
  /** Latest values in student units (@rcj/protocol SensorFrame). */
  readonly frame = new Float64Array(SensorFrame.LENGTH);
  /** Raw IR channel values (debug overlay). */
  readonly irChannels = new Float64Array(12);

  private readonly rngIr: Rng;
  private readonly rngUts: Rng;
  private readonly rngMpu: Rng;
  private readonly rngGray: Rng;
  private readonly grayCal: GrayscaleCalibration;
  private readonly utsEnabled = [true, true, true, true];
  private readonly driftDegPerS: number;
  private nextIrUs = 0;
  private nextUtsUs = 0;
  private nextMpuUs = 0;
  private lastMpuUs = 0;
  private gyroZeroYaw = 0;
  private gyroDriftDeg = 0;
  private gyroReady = false;

  constructor(seed: number) {
    this.rngIr = new Rng(deriveSeed(seed, 1));
    this.rngUts = new Rng(deriveSeed(seed, 2));
    this.rngMpu = new Rng(deriveSeed(seed, 3));
    this.rngGray = new Rng(deriveSeed(seed, 4));
    this.grayCal = makeGrayscaleCalibration(new Rng(deriveSeed(seed, 5)));
    this.driftDegPerS = new Rng(deriveSeed(seed, 6)).gaussian(SENSOR_PARAMS.mpu.driftSigmaDegPerS);
    this.frame.fill(888, SensorFrame.UTS, SensorFrame.UTS + 4);
    this.frame[SensorFrame.IR_MAX_IDX] = 1;
    this.frame[SensorFrame.IR_BALL_ANGLE] = 361;
  }

  /** Power-on / reset of the MPU: yaw is measured relative to the current orientation. */
  resetGyro(yaw: number, simTimeUs: number): void {
    this.gyroZeroYaw = yaw;
    this.gyroDriftDeg = 0;
    this.lastMpuUs = simTimeUs;
    this.gyroReady = true;
  }

  /** Clears the accumulated yaw drift; heading 0 stays where it was zeroed (power-on / kick-off). */
  clearGyroDrift(simTimeUs: number): void {
    this.gyroDriftDeg = 0;
    this.lastMpuUs = simTimeUs;
  }

  /**
   * Re-sample every sensor at the next update, e.g. after the robot was placed. (Rapier only
   * refreshes its ray-cast structures during a step, so samples taken outside one are stale.)
   */
  invalidate(): void {
    this.nextIrUs = 0;
    this.nextUtsUs = 0;
    this.nextMpuUs = 0;
  }

  setUltrasonicEnabled(side: number, enabled: boolean): void {
    if (side < 0 || side > 3 || this.utsEnabled[side] === enabled) return;
    this.utsEnabled[side] = enabled;
    if (!enabled) this.frame[SensorFrame.UTS + side] = 888;
  }

  update(simTimeUs: number, world: SensorWorld): void {
    if (!this.gyroReady) this.resetGyro(world.pose.yaw, simTimeUs);

    if (simTimeUs >= this.nextIrUs) {
      this.nextIrUs = simTimeUs + SENSOR_PARAMS.ir.updatePeriodUs;
      const ir = readIrRing(world, this.rngIr, this.irChannels);
      this.frame[SensorFrame.IR_MAX_VAL] = ir.maxVal;
      this.frame[SensorFrame.IR_AVG_VAL] = ir.avgVal;
      this.frame[SensorFrame.IR_MAX_IDX] = ir.maxIdx;
      this.frame[SensorFrame.IR_BALL_ANGLE] = ir.angle;
    }

    if (simTimeUs >= this.nextUtsUs) {
      this.nextUtsUs = simTimeUs + SENSOR_PARAMS.ultrasonic.updatePeriodUs;
      for (let side = 0; side < 4; side++) {
        this.frame[SensorFrame.UTS + side] = this.utsEnabled[side]
          ? readUltrasonic(world, side, this.rngUts)
          : 888;
      }
    }

    if (simTimeUs >= this.nextMpuUs) {
      this.nextMpuUs = simTimeUs + SENSOR_PARAMS.mpu.updatePeriodUs;
      this.gyroDriftDeg += (this.driftDegPerS * (simTimeUs - this.lastMpuUs)) / 1e6;
      this.lastMpuUs = simTimeUs;
      // Clockwise-positive degrees relative to power-on (CCW-positive sim yaw).
      const deg =
        (-(world.pose.yaw - this.gyroZeroYaw) * 180) / Math.PI +
        this.gyroDriftDeg +
        this.rngMpu.gaussian(SENSOR_PARAMS.mpu.noiseSigmaDeg);
      this.frame[SensorFrame.HEADING] = ((deg % 360) + 360) % 360;
    }

    readGrayscale(
      world,
      this.grayCal,
      this.rngGray,
      this.frame.subarray(SensorFrame.ANALOG, SensorFrame.ANALOG + 32),
    );
  }
}
