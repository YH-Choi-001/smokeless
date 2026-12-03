// Goalie for 2026 field
#include <Jason.h>
#include <Vector2d.h>
#include <WhiteLineScanner.h>

unsigned long lastReport = 0;

WhiteLineScanner whiteLine;

void setup() {
  Serial.begin(115200);
  robot.begin();
  robot.reset_heading();
  Serial.println("Goalie ready");
  whiteLine.reset();
}

void loop() {
  whiteLine.scan();
  const int heading = robot.get_heading();
  const int rotationSpeed = robot.get_rotation_spd();
  if (heading > 45 && heading < 315) {
    robot.polar_ctrl(0, 0, rotationSpeed);
  } else if (whiteLine.getAngle() == 361) {
    // white line is not detected, return to the penalty area line
    boolean arrived = false;
    while (!arrived && whiteLine.getAngle() == 361) {
      arrived = robot.move_to(left, 83, back, 25, 0, 1.0, 120, 5);
      whiteLine.scan();
    }
  } else {
    const int whiteLineAngle = whiteLine.getAngle();
    const Vector2d lineVector = Vector2d::fromPolar(whiteLineAngle, whiteLine.getDistance());
    const int ballAngle = robot.get_ir_ball_angle();
    const int ballStrength = robot.get_ir_avg_val();
    const Vector2d ballVector = ballStrength > 2 ? Vector2d::fromPolar(ballAngle, 120) : Vector2d();
    Vector2d motionVector = lineVector + ballVector.resolveAgainst(whiteLineAngle);
    const int utsBackBorder = 21;
    if (motionVector.getY() < 0 && robot.get_uts_dist(back) < utsBackBorder) {
      motionVector.setY((utsBackBorder - robot.get_uts_dist(back)) * 10);
    }
    robot.polar_ctrl(motionVector.getAngle(), motionVector.getMagnitude(), rotationSpeed);
  }
}
