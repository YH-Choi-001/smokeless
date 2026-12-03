// WhiteLineScanner.h - finds the white line from the 32 grayscale sensors (analogRead 0-31).
// getAngle() is 361 when no line is seen.
#pragma once

#include <Arduino.h>

class WhiteLineScanner {
private:
  uint32_t onWhite;
  uint8_t whiteCount;
  int whiteLineAngle;
  int whiteLineDistance;

  static const int sensorCount = 32;
  static const int sensorRadius = 16;
  static const int whiteThreshold = 512;

  void clearWhiteLine();
  bool isOnWhite(const int ch);
  void updateOnWhite();

public:
  WhiteLineScanner();
  virtual ~WhiteLineScanner() {}
  virtual void reset();
  virtual int getAngle();
  virtual int getDistance();
  virtual void scan();
};
