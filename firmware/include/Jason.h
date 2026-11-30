// Jason.h - Jason robot API for the RCJ simulator (docs/robot-api.md).
//
// Mirrors the Jason driver for the JM9 XRCU board (API reproduced with the author's
// permission). Not provided: EEPROM port/config getters and setters, monitor/display,
// camera getters, buttons.
#pragma once

#include <Arduino.h>

/** Motor indices. */
enum mtr_idx_t { LF = 0, RF = 1, RB = 2, LB = 3 };

/** Sides (note: not clockwise). */
enum side_t { front = 0, left = 1, right = 2, back = 3 };

class Jason {
  public:
    /** Activates the robot. Call in setup(); before this, sensors read their defaults. */
    void begin();
    void end();

    // motors
    void set_motor_spd(const uint8_t mtr_idx, int16_t spd);
    void polar_ctrl(int16_t angle, int16_t spd, int16_t rotation);
    void rect_ctrl(int16_t spd_x, int16_t spd_y, int16_t rotation);
    bool move_to(const uint8_t side1, const int16_t dist1, const uint8_t side2, const int16_t dist2,
                 const int16_t target_heading = 0, const double rotation_kp = 1.2,
                 const int16_t spd = 100, const int16_t threshold = 1);

    // compound eye (IR ball)
    int16_t get_ir_max_val();
    int16_t get_ir_avg_val();
    int8_t get_ir_max_idx();
    int16_t get_ir_ball_angle();

    // ultrasonics
    int16_t get_uts_dist(const uint8_t side);
    void disable_uts(const uint8_t side);
    void enable_uts(const uint8_t side);

    // heading (MPU-6050)
    int16_t get_heading();
    void reset_heading();
    int16_t get_rotation_spd(const int16_t target_heading = 0);

    // kicker and dribbler
    void set_kicker_state(const bool state);
    bool get_kicker_state();
    void set_dribbler_spd(const int16_t spd);

  private:
    bool active_ = false;
    bool kicker_ = false;
    double heading_offset_ = 0;
};

extern Jason robot;
