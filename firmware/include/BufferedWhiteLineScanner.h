// BufferedWhiteLineScanner.h - WhiteLineScanner that remembers which side of the line the
// robot came from: once the robot's centre crosses the line, getAngle() keeps pointing the
// way it crossed (instead of flipping 180 degrees) and getDistance() turns negative.
#pragma once

#include <WhiteLineScanner.h>

class BufferedWhiteLineScanner : public WhiteLineScanner {
private:
  bool isReversed;

public:
  BufferedWhiteLineScanner();
  virtual void reset() override;
  virtual int getAngle() override;
  virtual int getDistance() override;
  virtual void scan() override;
};
