// WhiteLineScanner.cpp - see WhiteLineScanner.h.
#include <WhiteLineScanner.h>

const int WhiteLineScanner::sensorCount;
const int WhiteLineScanner::sensorRadius;
const int WhiteLineScanner::whiteThreshold;

void WhiteLineScanner::clearWhiteLine() {
    onWhite = 0;
    whiteCount = 0;
    whiteLineAngle = 361;
    whiteLineDistance = 0;
}

bool WhiteLineScanner::isOnWhite(const int ch) {
    return (onWhite & (UINT32_C(1) << ch)) != 0;
}

void WhiteLineScanner::updateOnWhite() {
    whiteCount = 0;
    uint32_t bitmask = 1;
    for (int ch = 0; ch < sensorCount; ch++, bitmask <<= 1) {
        if (analogRead(ch) >= whiteThreshold) {
            onWhite |= bitmask;
            whiteCount++;
        } else {
            onWhite &= ~bitmask;
        }
    }
}

WhiteLineScanner::WhiteLineScanner() {
    reset();
}

void WhiteLineScanner::reset() {
    clearWhiteLine();
}

int WhiteLineScanner::getAngle() {
    return whiteLineAngle;
}

int WhiteLineScanner::getDistance() {
    return whiteLineDistance;
}

void WhiteLineScanner::scan() {
    updateOnWhite();
    if (whiteCount == 0) {
        clearWhiteLine();
        return;
    }
    int whiteIndices[sensorCount];
    {
        int i = 0;
        uint32_t bitmask = 1;
        for (int ch = 0; ch < sensorCount; ch++, bitmask <<= 1) {
            if ((onWhite & bitmask) != 0) {
                whiteIndices[i] = ch;
                i++;
            }
        }
    }
    if (whiteCount == 1) {
        whiteLineAngle = whiteIndices[0] * (360.0 / sensorCount);
        whiteLineDistance = sensorRadius;
        return;
    }
    int gaps[sensorCount];  // gap[i] == whiteIndices[i + 1] - whiteIndices[i]
    for (int i = 0; i < whiteCount; i++) {
        gaps[i] = (sensorCount + whiteIndices[(i + 1) % whiteCount] - whiteIndices[i]) % sensorCount;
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
        rightIndex += sensorCount;
    }
    whiteLineAngle = (int)((leftIndex + rightIndex) * ((360.0 / sensorCount) / 2)) % 360;

    // calculate white line distance
    double largestGapSectorAngle = gaps[largestGap] * (360.0 / sensorCount);
    if (largestGapSectorAngle > 180.0) {
        largestGapSectorAngle = 360.0 - largestGapSectorAngle;
        whiteLineAngle = (whiteLineAngle + 180) % 360;
    }
    whiteLineDistance = sensorRadius * cos(largestGapSectorAngle * (DEG_TO_RAD / 2.0));
}
