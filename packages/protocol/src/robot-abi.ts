/**
 * Robot ↔ simulator ABI (CLAUDE.md §2, principle 4). Mirrors firmware/include/robot_host.h;
 * a test in @rcj/robot-runtime checks the two stay in sync.
 */

export const SensorKind = {
  IR_MAX_VAL: 1,
  IR_AVG_VAL: 2,
  IR_MAX_IDX: 3,
  IR_BALL_ANGLE: 4,
  UTS_DIST: 5,
  HEADING: 6,
  ANALOG: 7,
} as const;
export type SensorKind = (typeof SensorKind)[keyof typeof SensorKind];

export const ActuatorKind = {
  MOTOR: 1,
  KICKER: 2,
  DRIBBLER: 3,
  UTS_ENABLE: 4,
} as const;
export type ActuatorKind = (typeof ActuatorKind)[keyof typeof ActuatorKind];

/**
 * Sensor frame: the latest sensor values the simulation publishes for one robot each step
 * (Float64). Student units: IR 0–255 / channel 1–12 / angle 0–359 (361 = no ball),
 * ultrasonic cm (888 = no echo), heading degrees clockwise, analog 0–1023.
 */
export const SensorFrame = {
  IR_MAX_VAL: 0,
  IR_AVG_VAL: 1,
  IR_MAX_IDX: 2,
  IR_BALL_ANGLE: 3,
  UTS: 4, // 4 sides: front, left, right, back
  HEADING: 8,
  ANALOG: 9, // 32 channels
  LENGTH: 41,
} as const;

/** Index into the sensor frame for (kind, index), or −1 if invalid. */
export function sensorFrameIndex(kind: number, index: number): number {
  switch (kind) {
    case SensorKind.IR_MAX_VAL:
      return SensorFrame.IR_MAX_VAL;
    case SensorKind.IR_AVG_VAL:
      return SensorFrame.IR_AVG_VAL;
    case SensorKind.IR_MAX_IDX:
      return SensorFrame.IR_MAX_IDX;
    case SensorKind.IR_BALL_ANGLE:
      return SensorFrame.IR_BALL_ANGLE;
    case SensorKind.UTS_DIST:
      return index >= 0 && index < 4 ? SensorFrame.UTS + index : -1;
    case SensorKind.HEADING:
      return SensorFrame.HEADING;
    case SensorKind.ANALOG:
      return index >= 0 && index < 32 ? SensorFrame.ANALOG + index : -1;
    default:
      return -1;
  }
}

/** Actuator frame: the robot's latest outputs (Float64). */
export const ActuatorFrame = {
  MOTOR: 0, // 4 motors, −255..255
  KICKER: 4, // 0/1
  DRIBBLER: 5, // 0..255
  UTS_ENABLE: 6, // 4 sides, 0/1 (default 1)
  LENGTH: 10,
} as const;

export function actuatorFrameIndex(kind: number, index: number): number {
  switch (kind) {
    case ActuatorKind.MOTOR:
      return index >= 0 && index < 4 ? ActuatorFrame.MOTOR + index : -1;
    case ActuatorKind.KICKER:
      return ActuatorFrame.KICKER;
    case ActuatorKind.DRIBBLER:
      return ActuatorFrame.DRIBBLER;
    case ActuatorKind.UTS_ENABLE:
      return index >= 0 && index < 4 ? ActuatorFrame.UTS_ENABLE + index : -1;
    default:
      return -1;
  }
}

export function initialActuatorFrame(): Float64Array {
  const f = new Float64Array(ActuatorFrame.LENGTH);
  f.fill(1, ActuatorFrame.UTS_ENABLE, ActuatorFrame.UTS_ENABLE + 4);
  return f;
}
