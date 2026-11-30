/** Starter sketch for a robot slot. */
export function defaultSketch(slot: number): string {
  return `// Robot R${slot + 1}: Arduino C++ with the Jason API (see docs/robot-api.md).
// Chases the ball with the IR ring and stays inside the white line.
#include <Jason.h>

unsigned long lastReport = 0;

void setup() {
  Serial.begin(115200);
  robot.begin();
  robot.reset_heading();
  Serial.println("R${slot + 1} ready");
}

// Direction of the white line (degrees clockwise from the front), or -1 if none is seen.
int whiteLineAngle() {
  float x = 0, y = 0;
  int count = 0;
  for (int ch = 0; ch < 32; ch++) {
    if (analogRead(ch) >= 512) {        // 10-bit: white >= 512 > green carpet
      float a = ch * 11.25 * DEG_TO_RAD;  // channel 0 = front, clockwise
      x += cos(a);
      y += sin(a);
      count++;
    }
  }
  if (count == 0) return -1;
  return ((int)(atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

void loop() {
  int rot = robot.get_rotation_spd();  // hold heading 0 with the gyro

  int line = whiteLineAngle();
  if (line >= 0) {
    robot.polar_ctrl(line + 180, 180, rot);  // back away from the line
    return;
  }

  int ball = robot.get_ir_ball_angle();  // 0..359, 361 = no ball
  if (ball == 361) {
    robot.rect_ctrl(0, 0, rot);
    return;
  }

  // Straight at the ball when it is in front; go around it when it is behind.
  int offset = 0;
  if (ball > 20 && ball < 340) offset = ball < 180 ? 45 : -45;
  robot.polar_ctrl(ball + offset, 140, rot);

  if (millis() - lastReport > 500) {
    lastReport = millis();
    Serial.print("ball ");
    Serial.print(ball);
    Serial.print(" deg, strength ");
    Serial.print(robot.get_ir_avg_val());
    Serial.print(", front ");
    Serial.print(robot.get_uts_dist(front));
    Serial.println(" cm");
  }
}
`;
}
