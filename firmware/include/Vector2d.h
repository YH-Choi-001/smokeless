// Vector2d.h - 2D vector in the robot frame: x to the right, y to the front; angles in
// degrees, 0 = front, clockwise-positive (Jason convention).
#pragma once

#include <Arduino.h>

class Vector2d {
private:
  double x;
  double y;
public:
  Vector2d();
  Vector2d(const double x0, const double y0);
  Vector2d(const Vector2d &rhs);
  Vector2d operator+(const Vector2d rhs) const;
  Vector2d operator-(const Vector2d rhs) const;
  Vector2d operator*(const double scale) const;
  Vector2d operator/(const double scale) const;
  double dot(const Vector2d rhs) const;
  // z of the 3D cross product: > 0 when rhs points anticlockwise (to the left) of this vector
  double cross(const Vector2d rhs) const;
  Vector2d projectOnto(const Vector2d rhs) const;
  Vector2d resolveAlong(const Vector2d rhs) const;
  Vector2d resolveAlong(const double angle) const;
  Vector2d resolveAgainst(const Vector2d rhs) const;
  Vector2d resolveAgainst(const double angle) const;
  double getX() const;
  double getY() const;
  void setX(const double x1);
  void setY(const double y1);
  Vector2d &operator=(const Vector2d rhs);
  double getAngle() const;
  double getMagnitude() const;
  operator double() const;
  operator String() const;
  Vector2d getUnitVector() const;

  static Vector2d fromPolar(const double angle, const double magnitude);
};
