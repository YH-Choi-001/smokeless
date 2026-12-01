// jason.cpp - Jason robot API on the simulator's host ABI. Motion maths and move_to follow the
// original Jason driver (JM9 XRCU, API reproduced with the author's permission).
#include <Jason.h>
#include <robot_host.h>

Jason robot;

void Jason::begin() { active_ = true; }

void Jason::end() {
    for (uint8_t i = 0; i < 4; i++) set_motor_spd(i, 0);
    set_dribbler_spd(0);
    set_kicker_state(false);
    active_ = false;
}

void Jason::set_motor_spd(const uint8_t mtr_idx, int16_t spd) {
    if (!active_ || mtr_idx >= 4) return;
    if (spd > 255) spd = 255;
    else if (spd < -255) spd = -255;
    rcj_actuator(RCJ_ACTUATOR_MOTOR, mtr_idx, spd);
}

void Jason::polar_ctrl(int16_t angle, int16_t spd, int16_t rotation) {
    if (spd > 255) spd = 255;
    else if (spd < -255) spd = -255;
    const int mtr_LF_linear_spd = sin((angle + 45) * DEG_TO_RAD) * spd;
    const int mtr_RF_linear_spd = sin((angle - 45) * DEG_TO_RAD) * spd;
    set_motor_spd(LF, mtr_LF_linear_spd + rotation);
    set_motor_spd(RF, mtr_RF_linear_spd + rotation);
    set_motor_spd(RB, -mtr_LF_linear_spd + rotation);
    set_motor_spd(LB, -mtr_RF_linear_spd + rotation);
}

void Jason::rect_ctrl(int16_t spd_x, int16_t spd_y, int16_t rotation) {
    const int mtr_LF_linear_spd = (spd_x + spd_y) * 0.707;
    const int mtr_RF_linear_spd = (spd_x - spd_y) * 0.707;
    set_motor_spd(LF, mtr_LF_linear_spd + rotation);
    set_motor_spd(RF, mtr_RF_linear_spd + rotation);
    set_motor_spd(RB, -mtr_LF_linear_spd + rotation);
    set_motor_spd(LB, -mtr_RF_linear_spd + rotation);
}

bool Jason::move_to(const uint8_t side1, const int16_t dist1, const uint8_t side2, const int16_t dist2,
                    const int16_t target_heading, const double rotation_kp, const int16_t spd,
                    const int16_t threshold) {
    if ((side1 == side2) || (side1 == front && side2 == back) || (side1 == back && side2 == front) ||
        (side1 == left && side2 == right) || (side1 == right && side2 == left)) {
        rect_ctrl(0, 0, 0);
        return false;
    }
    int dist_to_x = 0, dist_to_y = 0;
    const uint8_t sides[2] = {side1, side2};
    const int16_t dists[2] = {dist1, dist2};
    for (int i = 0; i < 2; i++) {
        switch (sides[i]) {
            case front: dist_to_y = get_uts_dist(front) - dists[i]; break;
            case left: dist_to_x = dists[i] - get_uts_dist(left); break;
            case right: dist_to_x = get_uts_dist(right) - dists[i]; break;
            case back: dist_to_y = dists[i] - get_uts_dist(back); break;
        }
    }
    int relative_heading = get_heading() - target_heading;
    while (relative_heading < -180) relative_heading += 360;
    while (relative_heading > 180) relative_heading -= 360;
    if ((abs(dist_to_x) <= threshold) && (abs(dist_to_y) <= threshold) && (relative_heading > -7) &&
        (relative_heading < 7)) {
        rect_ctrl(0, 0, 0);
        return true;
    }
    if (spd < 0 || spd > 255) {
        // dist_to_? is signed: its sign gives the direction, its magnitude gives the speed
        const int abs_dist_to_x = abs(dist_to_x);
        const int abs_dist_to_y = abs(dist_to_y);
        int spd_x = (abs_dist_to_x <= threshold) ? 0 : min(abs_dist_to_x / 2 + 80, 180);
        int spd_y = (abs_dist_to_y <= threshold) ? 0 : min(abs_dist_to_y / 2 + 80, 180);
        if (dist_to_x < 0) {
            spd_x = -spd_x;
        }
        if (dist_to_y < 0) {
            spd_y = -spd_y;
        }
        rect_ctrl(spd_x, spd_y, -relative_heading * rotation_kp);
    } else {
        polar_ctrl(atan2(dist_to_x, dist_to_y) * RAD_TO_DEG, spd, -relative_heading * rotation_kp);
    }
    return false;
}

int16_t Jason::get_ir_max_val() { return active_ ? (int16_t)rcj_sensor(RCJ_SENSOR_IR_MAX_VAL, 0) : 0; }
int16_t Jason::get_ir_avg_val() { return active_ ? (int16_t)rcj_sensor(RCJ_SENSOR_IR_AVG_VAL, 0) : 0; }
int8_t Jason::get_ir_max_idx() { return active_ ? (int8_t)rcj_sensor(RCJ_SENSOR_IR_MAX_IDX, 0) : 1; }
int16_t Jason::get_ir_ball_angle() { return active_ ? (int16_t)rcj_sensor(RCJ_SENSOR_IR_BALL_ANGLE, 0) : 361; }

int16_t Jason::get_uts_dist(const uint8_t side) {
    if (!active_ || side >= 4) return 888;
    return (int16_t)rcj_sensor(RCJ_SENSOR_UTS_DIST, side);
}
void Jason::disable_uts(const uint8_t side) {
    if (side < 4) rcj_actuator(RCJ_ACTUATOR_UTS_ENABLE, side, 0);
}
void Jason::enable_uts(const uint8_t side) {
    if (side < 4) rcj_actuator(RCJ_ACTUATOR_UTS_ENABLE, side, 1);
}

int16_t Jason::get_heading() {
    if (!active_) return 361;
    double h = rcj_sensor(RCJ_SENSOR_HEADING, 0) - heading_offset_;
    while (h < 0) h += 360;
    while (h >= 360) h -= 360;
    return (int16_t)h;
}
void Jason::reset_heading() { heading_offset_ = rcj_sensor(RCJ_SENSOR_HEADING, 0); }
int16_t Jason::get_rotation_spd(const int16_t target_heading) {
    int16_t heading = get_heading() - target_heading;
    while (heading > 180) heading -= 360;
    while (heading < -180) heading += 360;
    return -heading;
}

void Jason::set_kicker_state(const bool state) {
    kicker_ = state;
    rcj_actuator(RCJ_ACTUATOR_KICKER, 0, state ? 1 : 0);
}
bool Jason::get_kicker_state() { return kicker_; }
void Jason::set_dribbler_spd(const int16_t spd) { rcj_actuator(RCJ_ACTUATOR_DRIBBLER, 0, constrain(spd, 0, 255)); }
