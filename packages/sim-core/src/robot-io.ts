import {
  ActuatorFrame,
  SensorFrame,
  simYawToStudentDeg,
  type MotorSpeeds,
  type RobotCommand,
} from '@rcj/protocol';
import type { SimWorld } from './world';

/**
 * Fills a robot's sensor frame (@rcj/protocol SensorFrame) from the world.
 *
 * Phase 3: the MPU-6050 heading is live. IR, ultrasonic and grayscale models arrive in phase 4;
 * until then they report the Jason "nothing detected" defaults.
 */
export function writeSensorFrame(world: SimWorld, slot: number, out: Float64Array): void {
  const pose = world.robotPose(slot);
  out.fill(0);
  out[SensorFrame.IR_MAX_VAL] = 0;
  out[SensorFrame.IR_AVG_VAL] = 0;
  out[SensorFrame.IR_MAX_IDX] = 1;
  out[SensorFrame.IR_BALL_ANGLE] = 361;
  out.fill(888, SensorFrame.UTS, SensorFrame.UTS + 4);
  out[SensorFrame.HEADING] = pose ? simYawToStudentDeg(pose.yaw) : 0;
}

/** Converts a robot program's actuator frame into a drive command. */
export function commandFromActuators(frame: Float64Array): RobotCommand {
  const motor = (i: number) =>
    Math.max(-255, Math.min(255, Math.trunc(frame[ActuatorFrame.MOTOR + i] ?? 0)));
  const motors: MotorSpeeds = [motor(0), motor(1), motor(2), motor(3)];
  return {
    motors,
    kicker: (frame[ActuatorFrame.KICKER] ?? 0) >= 0.5,
    dribbler: Math.max(0, Math.min(255, Math.trunc(frame[ActuatorFrame.DRIBBLER] ?? 0))),
  };
}
