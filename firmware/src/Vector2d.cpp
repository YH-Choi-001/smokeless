// Vector2d.cpp - see Vector2d.h.
#include <Vector2d.h>

Vector2d::Vector2d() : x(0), y(0) {}

Vector2d::Vector2d(const double x0, const double y0) : x(x0), y(y0) {}

Vector2d::Vector2d(const Vector2d &rhs) : x(rhs.x), y(rhs.y) {}

Vector2d Vector2d::operator+(const Vector2d rhs) const {
    return Vector2d(x + rhs.x, y + rhs.y);
}

Vector2d Vector2d::operator-(const Vector2d rhs) const {
    return Vector2d(x - rhs.x, y - rhs.y);
}

Vector2d Vector2d::operator*(const double scale) const {
    return Vector2d(x * scale, y * scale);
}

Vector2d Vector2d::operator/(const double scale) const {
    return Vector2d(x / scale, y / scale);
}

double Vector2d::dot(const Vector2d rhs) const {
    return x * rhs.x + y * rhs.y;
}

double Vector2d::cross(const Vector2d rhs) const {
    return x * rhs.y - y * rhs.x;
}

Vector2d Vector2d::projectOnto(const Vector2d rhs) const {
    return rhs * dot(rhs) / (rhs.x * rhs.x + rhs.y * rhs.y);
}

Vector2d Vector2d::resolveAlong(const Vector2d rhs) const {
    return projectOnto(rhs);
}

Vector2d Vector2d::resolveAlong(const double angle) const {
    return resolveAlong(Vector2d::fromPolar(angle, 1.0));
}

Vector2d Vector2d::resolveAgainst(const Vector2d rhs) const {
    return (*this) - projectOnto(rhs);
}

Vector2d Vector2d::resolveAgainst(const double angle) const {
    return resolveAgainst(Vector2d::fromPolar(angle, 1.0));
}

void Vector2d::setX(const double x1) {
    x = x1;
}

void Vector2d::setY(const double y1) {
    y = y1;
}

Vector2d &Vector2d::operator=(const Vector2d rhs) {
    x = rhs.x;
    y = rhs.y;
    return (*this);
}

double Vector2d::getX() const {
    return x;
}

double Vector2d::getY() const {
    return y;
}

double Vector2d::getAngle() const {
    return RAD_TO_DEG * atan2(x, y);
}

double Vector2d::getMagnitude() const {
    return sqrt(x * x + y * y);
}

Vector2d::operator double() const {
    return getMagnitude();
}

Vector2d::operator String() const {
    String result = "(angle: ";
    result += getAngle();
    result += ", mag: ";
    result += getMagnitude();
    result += ")";
    return result;
}

Vector2d Vector2d::getUnitVector() const {
    const double mag = getMagnitude();
    return Vector2d(x / mag, y / mag);
}

Vector2d Vector2d::fromPolar(const double angle, const double magnitude) {
    const double angleRad = angle * DEG_TO_RAD;
    return Vector2d(magnitude * sin(angleRad), magnitude * cos(angleRad));
}
