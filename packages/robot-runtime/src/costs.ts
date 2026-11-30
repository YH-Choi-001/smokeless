import { ActuatorKind, SensorKind } from '@rcj/protocol';

/**
 * Virtual-time cost model (CLAUDE.md §2, principle 4; ASSUMPTION A23).
 * Every host call charges this many microseconds to the robot's clock before it returns.
 * Values approximate an STM32 talking to the XRCU peripherals.
 */
export const COSTS_US = {
  timeQuery: 1, // millis()/micros()
  serialPerByte: 10, // buffered USB serial
  sensor: {
    [SensorKind.IR_MAX_VAL]: 300, // compound-eye I²C transaction
    [SensorKind.IR_AVG_VAL]: 300,
    [SensorKind.IR_MAX_IDX]: 300,
    [SensorKind.IR_BALL_ANGLE]: 300,
    [SensorKind.UTS_DIST]: 300, // read the module's latest measurement
    [SensorKind.HEADING]: 400, // MPU-6050 DMP FIFO read
    [SensorKind.ANALOG]: 10, // ADC conversion via multiplexer
  } as Record<number, number>,
  actuator: {
    [ActuatorKind.MOTOR]: 5,
    [ActuatorKind.KICKER]: 2,
    [ActuatorKind.DRIBBLER]: 2,
    [ActuatorKind.UTS_ENABLE]: 50,
  } as Record<number, number>,
  unknown: 10,
} as const;
