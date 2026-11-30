// robot_host.h - WebAssembly imports provided by the simulator (module "robot").
//
// This is the only boundary between student code and the simulator. Every call charges
// virtual time according to the host's cost model (docs/robot-api.md, "Virtual time").
// Keep the enums in sync with packages/robot-runtime/src/abi.ts (checked by a test).
#pragma once
#include <stdint.h>

#define RCJ_IMPORT(name) __attribute__((import_module("robot"), import_name(#name)))

enum rcj_sensor_kind {
    RCJ_SENSOR_IR_MAX_VAL = 1,
    RCJ_SENSOR_IR_AVG_VAL = 2,
    RCJ_SENSOR_IR_MAX_IDX = 3,
    RCJ_SENSOR_IR_BALL_ANGLE = 4,
    RCJ_SENSOR_UTS_DIST = 5,   // index: side_t
    RCJ_SENSOR_HEADING = 6,    // absolute heading, degrees clockwise [0, 360)
    RCJ_SENSOR_ANALOG = 7,     // index: channel 0..31, 10-bit
};

enum rcj_actuator_kind {
    RCJ_ACTUATOR_MOTOR = 1,       // index: mtr_idx_t, value: -255..255
    RCJ_ACTUATOR_KICKER = 2,      // value: 0/1
    RCJ_ACTUATOR_DRIBBLER = 3,    // value: 0..255
    RCJ_ACTUATOR_UTS_ENABLE = 4,  // index: side_t, value: 0/1
};

#ifdef __cplusplus
extern "C" {
#endif
/** Robot's virtual clock in microseconds. */
RCJ_IMPORT(time_us) double rcj_time_us(void);
/** Advance the virtual clock by `us` (may block until the simulation catches up). */
RCJ_IMPORT(advance) void rcj_advance(double us);
RCJ_IMPORT(sensor) double rcj_sensor(int32_t kind, int32_t index);
RCJ_IMPORT(actuator) void rcj_actuator(int32_t kind, int32_t index, double value);
RCJ_IMPORT(serial_write) void rcj_serial_write(const uint8_t *data, int32_t length);
#ifdef __cplusplus
}
#endif
