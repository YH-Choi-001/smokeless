// Striker for 2026 field
#include <Jason.h>
#include <Vector2d.h>
#include <BufferedWhiteLineScanner.h>

unsigned long lastReport = 0;

BufferedWhiteLineScanner whiteLine;

bool isBallCaptured;
const unsigned long kickPeriodMillis = 5;
const unsigned long kickerRechargePeriodMillis = 1000;
unsigned long retractKickerTimeMillis;

void setup() {
  Serial.begin(115200);
  robot.begin();
  robot.reset_heading();
  Serial.println("Striker ready");

  whiteLine.reset();

  isBallCaptured = false;
  retractKickerTimeMillis = 0;
}

Vector2d stayAwayFromWhiteLine(const Vector2d motionVector, const int repelSpeedMultiplier = 15) {
  const int whiteLineAngle = whiteLine.getAngle();
  const int whiteLineDistance = whiteLine.getDistance();

  if (whiteLineAngle == 361) {
    // white line is not detected
    return motionVector;
  }

  if (motionVector.dot(Vector2d::fromPolar(whiteLineAngle, 1)) <= 0) {
    // motion vector does not go out of bounds
    return motionVector;
  }

  // we need to maintain distance from the white line

  // the component parallel to the white line
  const Vector2d nonOutboundComponent = motionVector.resolveAgainst(whiteLineAngle);

  // the component perpendicular to the white line
  const Vector2d recoveryFromWhiteLine = Vector2d::fromPolar(whiteLineAngle + 180, (14 - whiteLineDistance) * repelSpeedMultiplier);

  return nonOutboundComponent + recoveryFromWhiteLine;
}

int findGoalHeading() {
  const int utsLeft = robot.get_uts_dist(left);
  const int utsRight = robot.get_uts_dist(right);

  // use the longer reading to avoid other robots' disturbance
  const double distToCenterline = (utsRight > utsLeft) ? (utsRight - 83) : (83 - utsLeft);
  const double distToGoal = robot.get_uts_dist(front);
  return RAD_TO_DEG * atan(distToCenterline / distToGoal);
}

void kick() {
  const unsigned long currMillis = millis();
  if (currMillis - retractKickerTimeMillis > kickerRechargePeriodMillis) {
    robot.set_kicker_state(true);
    retractKickerTimeMillis = currMillis + kickPeriodMillis;
  }
}

void updateKicker() {
  // retract the kicker if kick period is over
  if (millis() > retractKickerTimeMillis) {
    robot.set_kicker_state(false);
  }
}

int wrapAngleTo180(int angle) {
  angle %= 360;
  while (angle > 180) {
    angle -= 360;
  }
  while (angle < -180) {
    angle += 360;
  }
  return angle;
}

void loop() {
  updateKicker();

  whiteLine.scan();
  const int ballStrength = robot.get_ir_avg_val();
  const int heading = wrapAngleTo180(robot.get_heading());
  const int rotationSpeed = robot.get_rotation_spd();
  if (heading > 45 || heading < -45) {
    // heading is heavily distorted, fix the heading first
    robot.polar_ctrl(0, 0, rotationSpeed);
    isBallCaptured = false;
  } else if (ballStrength < 5) {
    // ball not found, move to standby position
    robot.move_to(left, 63, back, 45, 0, 1.0, 120, 5);
    isBallCaptured = false;
  } else {
    // ball found
    const int ballAngle = wrapAngleTo180(robot.get_ir_ball_angle());
    // Schmitt trigger
    if (isBallCaptured) {
      if (ballStrength < 75 || (ballAngle < -20 || 20 < ballAngle)) {
        isBallCaptured = false;
      }
    } else {
      if (ballStrength > 76 && (-7 < ballAngle && ballAngle < 7)) {
        isBallCaptured = true;
      }
    }

    if (isBallCaptured) {
      const int goalHeading = findGoalHeading();
      const int headingDifference = wrapAngleTo180(heading - goalHeading);
      const int motionHeading = -headingDifference;
      const int motionSpeed = 90 + robot.get_uts_dist(front);
      const Vector2d motionVector = stayAwayFromWhiteLine(Vector2d::fromPolar(motionHeading, motionSpeed));
      const int rotationSpeed = robot.get_rotation_spd(goalHeading);
      robot.polar_ctrl(motionVector.getAngle(), motionVector.getMagnitude(), rotationSpeed);

      // check if we're aligned to the goal
      if (abs(headingDifference) < 5) {
        kick();
      }
    } else {
      // ball is not captured

      // calculate motion heading
      int motionHeading;
      if (-12 < ballAngle && ballAngle < 12) {
        motionHeading = ballAngle;
      } else {
        const int offset = min(abs(ballAngle), 90) * ballStrength / 75;
        motionHeading = ballAngle + ((ballAngle >= 0) ? offset : (-offset));
      }

      const int motionSpeed = 100 + 75 - ballStrength;
      Vector2d motionVector = Vector2d::fromPolar(motionHeading, motionSpeed);

      // prevent colliding with defender robot
      const int utsBackBorder = 45;
      if (motionVector.getY() < 0 && robot.get_uts_dist(back) < utsBackBorder) {
        motionVector.setY((utsBackBorder - robot.get_uts_dist(back)) * 10);
      }

      // stay away from the white line
      motionVector = stayAwayFromWhiteLine(motionVector);

      const int rotationSpeed = robot.get_rotation_spd();

      robot.polar_ctrl(motionVector.getAngle(), motionVector.getMagnitude(), rotationSpeed);
    }
  }
}
