// BufferedWhiteLineScanner.cpp - see BufferedWhiteLineScanner.h.
#include <BufferedWhiteLineScanner.h>

BufferedWhiteLineScanner::BufferedWhiteLineScanner(): WhiteLineScanner(), isReversed(false) {
    //
}

void BufferedWhiteLineScanner::reset() {
    WhiteLineScanner::reset();
    isReversed = false;
}

int BufferedWhiteLineScanner::getAngle() {
    const int angle = WhiteLineScanner::getAngle();
    return isReversed ? (angle + 180) % 360 : angle;
}

int BufferedWhiteLineScanner::getDistance() {
    const int distance = WhiteLineScanner::getDistance();
    return isReversed ? -distance : distance;
}

void BufferedWhiteLineScanner::scan() {
    const int oldAngle = WhiteLineScanner::getAngle();
    WhiteLineScanner::scan();
    const int newAngle = WhiteLineScanner::getAngle();
    // angle between the old and new readings, in [0, 180] (359 -> 0 is 1 degree, not 359)
    int angleChange = abs(newAngle - oldAngle);
    if (angleChange > 180) {
        angleChange = 360 - angleChange;
    }

    // 3 states
    // 4 transitions (+ 3 reflexive transitions)
    // a) no-line to shallow line
    // b) shallow line to deep line
    // c) deep line to shallow line
    // d) shallow line to no-line
    if (oldAngle == 361 || newAngle == 361) {
        // transitions between no-line and shallow line
        isReversed = false;
    } else if (angleChange > 120) {
        // transitions between shallow line and deep line
        isReversed = !isReversed;
    }
}
