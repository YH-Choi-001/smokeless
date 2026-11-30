import { ActuatorFrame, SensorFrame, type MotorSpeeds, type RobotCommand } from '@rcj/protocol';
import type { SimWorld } from './world';

/** Copies a robot's latest sensor values (@rcj/protocol SensorFrame) into `out`. */
export function writeSensorFrame(world: SimWorld, slot: number, out: Float64Array): void {
  const frame = world.robotSensorFrame(slot);
  if (frame) {
    out.set(frame);
    return;
  }
  // Benched robot: Jason's "nothing connected" defaults.
  out.fill(0);
  out[SensorFrame.IR_MAX_IDX] = 1;
  out[SensorFrame.IR_BALL_ANGLE] = 361;
  out.fill(888, SensorFrame.UTS, SensorFrame.UTS + 4);
}

/** Applies a robot program's actuator frame: drive command plus ultrasonic enables. */
export function applyActuatorFrame(world: SimWorld, slot: number, frame: Float64Array): void {
  world.setRobotCommand(slot, commandFromActuators(frame));
  for (let side = 0; side < 4; side++) {
    world.setUltrasonicEnabled(slot, side, (frame[ActuatorFrame.UTS_ENABLE + side] ?? 1) >= 0.5);
  }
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
