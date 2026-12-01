// Goalie
#include <Jason.h>

unsigned long lastReport = 0;

uint32_t onWhite;
uint8_t whiteCount;
int whiteLineAngle;
int whiteLineDistance;

void clearWhiteLine() {
  whiteLineAngle = 361;
  whiteLineDistance = -1;
}

void setup() {
  Serial.begin(115200);
  robot.begin();
  robot.reset_heading();
  Serial.println("Goalie ready");
  onWhite = 0;
  whiteCount = 0;
  clearWhiteLine();
}

void updateOnWhite() {
  whiteCount = 0;
  int bitmask = (1 << 0);
  for (int ch = 0; ch < 32; ch++, bitmask <<= 1) {
    if (analogRead(ch) >= 512) {
      onWhite |= bitmask;
      whiteCount++;
    } else {
      onWhite &= ~bitmask;
    }
  }
}

bool isOnWhite(const int ch) {
  return (onWhite & (1 << ch)) != 0;
}


void updateWhiteLinePosition() {
  updateOnWhite();
  if (whiteCount == 0) {
    clearWhiteLine();
    return;
  }
  // int whiteIndices[whiteCount];
  int whiteIndices[32];
  {
    int i = 0;
    for (int ch = 0; ch < 32; ch++) {
      if (isOnWhite(ch)) {
        whiteIndices[i] = ch;
        i++;
      }
    }
  }
  if (whiteCount == 1) {
    whiteLineAngle = whiteIndices[0] * (360.0 / 32);
    whiteLineDistance = 16;
    return;
  }
  // int gaps[whiteCount];  // gap[i] == whiteIndices[i + 1] - whiteIndices[i]
  int gaps[32];
  for (int i = 0; i < whiteCount; i++) {
    gaps[i] = (32 + whiteIndices[(i + 1) % whiteCount] - whiteIndices[i]) % 32;
  }

  // find the largest gap
  int largestGap = 0;  // [0, whiteCount)
  for (int i = 1; i < whiteCount; i++) {
    if (gaps[i] > gaps[largestGap]) {
      largestGap = i;
    }
  }

  // calculate white line angle
  int leftIndex = whiteIndices[largestGap];
  int rightIndex = whiteIndices[(largestGap + 1) % whiteCount];
  if (leftIndex > rightIndex) {
    rightIndex += 32;
  }
  whiteLineAngle = (int)((leftIndex + rightIndex) * ((360.0 / 32) / 2)) % 360;

  // calculate white line distance
  double largestGapSectorAngle = gaps[largestGap] * (360.0 / 32);
  if (largestGapSectorAngle > 180.0) {
    largestGapSectorAngle = 360.0 - largestGapSectorAngle;
    whiteLineAngle = (whiteLineAngle + 180) % 360;
  }
  whiteLineDistance = 16.0 * cos(largestGapSectorAngle * (DEG_TO_RAD / 2.0));
}

class Vector2d {
private:
  double x;
  double y;
public:
  Vector2d() : x(0), y(0) {}
  Vector2d(const double x0, const double y0) : x(x0), y(y0) {}
  Vector2d(const Vector2d &rhs) : x(rhs.x), y(rhs.y) {}
  Vector2d operator+(const Vector2d rhs) const {
    return Vector2d(x + rhs.x, y + rhs.y);
  }
  Vector2d operator-(const Vector2d rhs) const {
    return Vector2d(x - rhs.x, y - rhs.y);
  }
  Vector2d operator*(const double scale) const {
    return Vector2d(x * scale, y * scale);
  }
  Vector2d operator/(const double scale) const {
    return Vector2d(x / scale, y / scale);
  }
  double dot(const Vector2d rhs) const {
    return x * rhs.x + y * rhs.y;
  }
  double cross(const Vector2d rhs) const {
    return x * rhs.y + y * rhs.x;
  }
  Vector2d projectOnto(const Vector2d rhs) const {
    return rhs * dot(rhs) / (rhs.x * rhs.x + rhs.y * rhs.y);
  }
  Vector2d resolveAlong(const Vector2d rhs) const {
    return projectOnto(rhs);
  }
  Vector2d resolveAlong(const double angle) const {
    return resolveAlong(Vector2d::fromPolar(angle, 1.0));
  }
  Vector2d resolveAgainst(const Vector2d rhs) const {
    return (*this) - projectOnto(rhs);
  }
  Vector2d resolveAgainst(const double angle) const {
    return resolveAgainst(Vector2d::fromPolar(angle, 1.0));
  }
  void setX(const double x1) {
    x = x1;
  }
  void setY(const double y1) {
    y = y1;
  }
  double getX() const {
    return x;
  }
  double getY() const {
    return y;
  }
  double getAngle() const {
    return RAD_TO_DEG * atan2(x, y);
  }
  double getMagnitude() const {
    return sqrt(x * x + y * y);
  }
  operator double() const {
    return getMagnitude();
  }
  operator String() const {
    String result = "(angle: ";
    result += getAngle();
    result += ", mag: ";
    result += getMagnitude();
    result += ")";
    return result;
  }
  Vector2d getUnitVector() const {
    const double mag = getMagnitude();
    return Vector2d(x / mag, y / mag);
  }
  static Vector2d fromPolar(const double angle, const double magnitude) {
    const double angleRad = angle * DEG_TO_RAD;
    return Vector2d(magnitude * sin(angleRad), magnitude * cos(angleRad));
  }
};

void loop() {
  updateWhiteLinePosition();
  const int heading = robot.get_heading();
  const int rotationSpeed = robot.get_rotation_spd();
  if (heading > 45 && heading < 315) {
    robot.polar_ctrl(0, 0, rotationSpeed);
  } else if (whiteLineDistance == -1) {
    boolean arrived = false;
    while (!arrived && whiteLineDistance == -1) {
      arrived = robot.move_to(left, 83, back, 25, 0, 1.0, 100, 5);
      updateWhiteLinePosition();
    }
  } else {
    const Vector2d lineVector = Vector2d::fromPolar(whiteLineAngle, whiteLineDistance);
    const int ballAngle = robot.get_ir_ball_angle();
    const int ballStrength = robot.get_ir_avg_val();
    const Vector2d ballVector = ballStrength > 2 ? Vector2d::fromPolar(ballAngle, 120) : Vector2d();
    Vector2d motionVector = lineVector + ballVector.resolveAgainst(whiteLineAngle);
    const int utsBackBorder = 21;
    if (robot.get_uts_dist(back) < utsBackBorder) {
      motionVector.setX(utsBackBorder - robot.get_uts_dist(back));
    }
    robot.polar_ctrl(motionVector.getAngle(), motionVector.getMagnitude(), rotationSpeed);
  }
}
