/** Starter sketch for a robot slot. */
export function defaultSketch(slot: number): string {
  return `// Robot R${slot + 1}: Arduino C++ with the Jason API (see docs/robot-api.md).
#include <Jason.h>

unsigned long legStart = 0;
int leg = 0;

void setup() {
  Serial.begin(115200);
  robot.begin();
  robot.reset_heading();
  Serial.println("Hello from R${slot + 1}!");
}

void loop() {
  // Drive a square without turning: change direction every 0.8 s,
  // holding the heading with the gyro.
  if (millis() - legStart > 800) {
    legStart = millis();
    leg = (leg + 1) % 4;
    Serial.print("leg ");
    Serial.print(leg);
    Serial.print(", heading ");
    Serial.println(robot.get_heading());
  }
  robot.polar_ctrl(leg * 90, 120, robot.get_rotation_spd());
}
`;
}
