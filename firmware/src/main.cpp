// main.cpp - Arduino program entry: setup() once, then loop() forever.
#include <Arduino.h>
#include <robot_host.h>

// ASSUMPTION(A23): each pass through loop() costs 10 µs of MCU time (background tasks and call
// overhead), so even a loop() with no API calls advances the robot's virtual clock.
static const double LOOP_OVERHEAD_US = 10.0;

int main(void) {
    setup();
    for (;;) {
        loop();
        rcj_advance(LOOP_OVERHEAD_US);
    }
    return 0;
}
