import { SketchCompiler } from '@rcj/compiler';
import { SKETCH_TEMPLATES } from '@rcj/firmware/examples';
import {
  ActuatorFrame,
  SensorFrame,
  actuatorFrameIndex,
  defaultSimConfig,
  initialActuatorFrame,
  sensorFrameIndex,
  simYawToStudentDeg,
} from '@rcj/protocol';
import { SimWorld, applyActuatorFrame, writeSensorFrame } from '@rcj/sim-core';
import { describe, expect, it } from 'vitest';
import { StopSignal } from './channel';
import { DirectChannel } from './direct';
import { runRobotProgram, type ProgramOutcome } from './host';

const compiler = new SketchCompiler();

async function build(source: string): Promise<WebAssembly.Module> {
  const r = await compiler.compile(source);
  if (!r.ok) throw new Error(r.log);
  return WebAssembly.compile(r.wasm! as BufferSource);
}

interface Scene {
  robot?: { x: number; z: number; yaw: number };
  ball?: { x: number; z: number };
}

/** Runs a sketch on robot slot 0 for `seconds` of sim time, headless and single-threaded. */
async function runSketch(source: string, seconds: number, scene: Scene = {}) {
  const module = await build(source);
  const world = await SimWorld.create(defaultSimConfig({ fieldEdition: '2026' }));
  world.placeBall(scene.ball?.x ?? 0.9, scene.ball?.z ?? 0.7);
  world.deployRobot(0, scene.robot ?? { x: -0.9, z: 0, yaw: 0 });
  const sensors = new Float64Array(SensorFrame.LENGTH);
  const actuators = initialActuatorFrame();
  const channel = new DirectChannel(
    {
      simTimeUs: () => world.simTimeUs,
      step: () => {
        applyActuatorFrame(world, 0, actuators);
        world.step();
      },
      readSensor: (kind, index) => {
        writeSensorFrame(world, 0, sensors);
        return sensors[sensorFrameIndex(kind, index)] ?? 0;
      },
      writeActuator: (kind, index, value) => {
        const i = actuatorFrameIndex(kind, index);
        if (i >= 0) actuators[i] = value;
      },
    },
    seconds * 1e6,
    () => {
      throw new StopSignal();
    },
  );
  const outcome: ProgramOutcome = runRobotProgram(module, channel);
  const result = {
    outcome,
    serial: channel.serialText(),
    pose: world.robotPose(0)!,
    ball: world.ballPosition(),
    halfWidth: world.field.spec.playWidth / 2,
    inner: { x: world.field.innerLength / 2, z: world.field.innerWidth / 2 },
    simTime: world.simTime,
    actuators: Array.from(actuators),
  };
  world.dispose();
  return result;
}

describe('robot programs end to end (compile → WASM → lockstep → physics)', () => {
  it(
    'drives with rect_ctrl, times with delay()/millis() and prints over Serial',
    { timeout: 60_000 },
    async () => {
      const r = await runSketch(
        `#include <Jason.h>
       void setup() {
         Serial.begin(115200);
         robot.begin();
         Serial.println("boot");
         robot.rect_ctrl(0, 255, 0);
         delay(500);
         robot.rect_ctrl(0, 0, 0);
         Serial.print("t=");
         Serial.println(millis());
       }
       void loop() { delay(1000); }`,
        1.5,
      );
      expect(r.outcome).toEqual({ kind: 'stopped' });
      expect(r.serial).toMatch(/^boot\r\nt=50\d\r\n$/);
      // 0.5 s at full forward from rest: ≈ 0.8 m along +X, then brakes to a stop.
      expect(r.pose.x - -0.9).toBeGreaterThan(0.6);
      expect(r.pose.x - -0.9).toBeLessThan(1.4); // plus some coasting while braking
      expect(Math.abs(r.pose.z)).toBeLessThan(0.01);
      expect(r.actuators.slice(ActuatorFrame.MOTOR, ActuatorFrame.MOTOR + 4)).toEqual([0, 0, 0, 0]);
    },
  );

  it(
    'reads the MPU heading: clockwise positive, relative to reset_heading()',
    { timeout: 60_000 },
    async () => {
      const r = await runSketch(
        `#include <Jason.h>
       void setup() {
         robot.begin();
         robot.reset_heading();
         for (int i = 0; i < 4; i++) robot.set_motor_spd(i, 40);
         delay(250);
         for (int i = 0; i < 4; i++) robot.set_motor_spd(i, 0);
         delay(200);
         Serial.println(robot.get_heading());
         Serial.println(robot.get_rotation_spd(0));
       }
       void loop() { delay(100); }`,
        1,
      );
      const [heading, rot] = r.serial.trim().split(/\r?\n/).map(Number);
      const simHeading = simYawToStudentDeg(r.pose.yaw);
      expect(heading).toBeGreaterThan(30);
      expect(heading).toBeLessThan(180);
      expect(Math.abs(heading! - Math.trunc(simHeading))).toBeLessThanOrEqual(1);
      expect(rot).toBe(-heading!);
    },
  );

  it(
    'is deterministic: the same sketch gives identical serial output and final pose',
    { timeout: 60_000 },
    async () => {
      const sketch = `#include <Jason.h>
      void setup() { robot.begin(); randomSeed(7); }
      void loop() {
        robot.polar_ctrl(random(0, 360), 150, robot.get_rotation_spd());
        Serial.println(millis());
        delay(random(5, 40));
      }`;
      const a = await runSketch(sketch, 1);
      const b = await runSketch(sketch, 1);
      expect(a.serial).toBe(b.serial);
      expect(a.pose).toEqual(b.pose);
    },
  );

  it.each([
    [
      'stack overflow',
      'int depth(int n) { volatile char buf[1024]; buf[0] = n; return depth(n + 1) + buf[0]; }\n' +
        'void setup() { Serial.println(depth(1)); }\nvoid loop() {}\n',
      /stack overflow|memory access/,
    ],
    [
      'wild pointer',
      'void setup() { volatile int *p = (int *)0xFFFFFFF0; *p = 1; }\nvoid loop() {}\n',
      /memory access/,
    ],
  ])(
    'reports a %s crash with a readable reason',
    { timeout: 60_000 },
    async (_name, sketch, reason) => {
      const r = await runSketch(sketch, 1);
      expect(r.outcome.kind).toBe('crashed');
      if (r.outcome.kind === 'crashed') expect(r.outcome.message).toMatch(reason);
    },
  );

  it('chases the ball with the IR ring until it is captured', { timeout: 60_000 }, async () => {
    const r = await runSketch(
      `#include <Jason.h>
       bool reported = false;
       void setup() { robot.begin(); robot.reset_heading(); }
       void loop() {
         int angle = robot.get_ir_ball_angle();
         if (angle == 361) { robot.rect_ctrl(0, 0, 0); return; }
         bool captured = robot.get_ir_avg_val() > 70;
         if (captured && !reported) {
           reported = true;
           Serial.print("captured at ");
           Serial.println(angle);
         }
         // Keep following: gently once captured.
         robot.polar_ctrl(angle, captured ? 50 : 110, robot.get_rotation_spd());
       }`,
      4,
      { robot: { x: -0.6, z: 0, yaw: 0 }, ball: { x: 0.2, z: 0.35 } },
    );
    expect(r.serial).toMatch(/^captured at \d+\r\n$/);
    // Still with the ball at the end.
    expect(Math.hypot(r.ball.x - r.pose.x, r.ball.z - r.pose.z)).toBeLessThan(0.2);
  });

  it(
    'stops at the white line using analogRead (10-bit, threshold 512)',
    { timeout: 60_000 },
    async () => {
      const r = await runSketch(
        `#include <Jason.h>
       bool onLine() {
         for (int ch = 0; ch < 32; ch++) if (analogRead(ch) >= 512) return true;
         return false;
       }
       void setup() { robot.begin(); }
       void loop() {
         if (onLine()) { robot.rect_ctrl(0, 0, 0); Serial.println("line"); delay(100000); }
         robot.rect_ctrl(0, 120, 0);
       }`,
        3,
        { robot: { x: 0.3, z: 0.1, yaw: -Math.PI / 2 } }, // facing +Z, towards the side line
      );
      expect(r.serial).toBe('line\r\n');
      // Stopped before leaving the field: centre still inside the line, past the start.
      expect(r.pose.z).toBeGreaterThan(0.5);
      expect(r.pose.z).toBeLessThan(r.halfWidth);
    },
  );

  it(
    'positions itself with Jason move_to() using ultrasonics and the gyro',
    { timeout: 60_000 },
    async () => {
      const r = await runSketch(
        `#include <Jason.h>
       bool reported = false;
       void setup() { robot.begin(); robot.reset_heading(); }
       void loop() {
         // As in real Jason code: call move_to() every loop; it brakes and corrects overshoot.
         if (robot.move_to(left, 40, back, 30) && !reported) {
           reported = true;
           Serial.println("arrived");
         }
       }`,
        8,
        { robot: { x: 0, z: 0, yaw: 0 } },
      );
      expect(r.serial).toBe('arrived\r\n');
      // Facing +X: left sensor reads the −Z wall, back sensor the −X wall (7 cm from centre).
      expect(Math.abs(r.pose.z - (-r.inner.z + 0.07 + 0.4))).toBeLessThan(0.03);
      expect(Math.abs(r.pose.x - (-r.inner.x + 0.07 + 0.3))).toBeLessThan(0.03);
    },
  );

  it.each([
    // Targets on the far side of each axis: the robot must drive towards −X and −Z (it drove the
    // wrong way while |distance| < 160 cm: the speed ignored the distance's sign).
    ['left', 40, 'back', 30],
    // …and towards +X and +Z.
    ['right', 40, 'front', 30],
  ])(
    'positions itself with Jason move_to() in rect_ctrl mode (spd out of range): %s %i cm, %s %i cm',
    { timeout: 60_000 },
    async (side1, dist1, side2, dist2) => {
      const r = await runSketch(
        `#include <Jason.h>
       bool reported = false;
       void setup() { robot.begin(); robot.reset_heading(); }
       void loop() {
         // spd = -1 selects rect_ctrl with per-axis speeds (Jason: spd outside 0..255).
         if (robot.move_to(${side1}, ${dist1}, ${side2}, ${dist2}, 0, 1.2, -1, 2) && !reported) {
           reported = true;
           Serial.println("arrived");
         }
       }`,
        8,
        { robot: { x: 0, z: 0, yaw: 0 } },
      );
      expect(r.serial).toBe('arrived\r\n');
      // Facing +X: left/right sensors read the −Z/+Z walls, back/front the −X/+X walls (7 cm out).
      const zSign = side1 === 'left' ? -1 : 1;
      const xSign = side2 === 'back' ? -1 : 1;
      expect(Math.abs(r.pose.z - zSign * (r.inner.z - 0.07 - dist1 / 100))).toBeLessThan(0.04);
      expect(Math.abs(r.pose.x - xSign * (r.inner.x - 0.07 - dist2 / 100))).toBeLessThan(0.04);
    },
  );

  it('an empty loop() still advances virtual time (no hang)', { timeout: 60_000 }, async () => {
    const r = await runSketch('void setup() {}\nvoid loop() {}\n', 0.2);
    expect(r.outcome).toEqual({ kind: 'stopped' });
    expect(r.simTime).toBeGreaterThanOrEqual(0.2);
  });
  it('runs the striker template: it drives at the ball', { timeout: 60_000 }, async () => {
    const r = await runSketch(SKETCH_TEMPLATES.striker, 2, {
      robot: { x: -0.6, z: 0, yaw: 0 },
      ball: { x: 0.2, z: 0.3 },
    });
    expect(r.outcome).toEqual({ kind: 'stopped' });
    expect(r.serial).toMatch(/^Striker ready\r\n(ball \d+ deg, strength \d+, front \d+ cm\r\n)+$/);
    expect(Math.hypot(r.ball.x - r.pose.x, r.ball.z - r.pose.z)).toBeLessThan(0.3);
  });

  it(
    'runs the 2026 striker template: it reaches the ball and pushes it towards the +X goal',
    { timeout: 60_000 },
    async () => {
      const r = await runSketch(SKETCH_TEMPLATES.striker2026, 1, {
        robot: { x: -0.6, z: 0, yaw: 0 },
        ball: { x: 0.2, z: 0.3 },
      });
      expect(r.outcome).toEqual({ kind: 'stopped' });
      expect(r.serial).toBe('Striker ready\r\n');
      expect(Math.hypot(r.ball.x - r.pose.x, r.ball.z - r.pose.z)).toBeLessThan(0.3);
      expect(r.ball.x).toBeGreaterThan(0.3);
    },
  );

  it.each([
    ['goalie', 'left', 0.4],
    ['goalie', 'centre', 0],
    ['goalie', 'right', -0.4],
    ['goalie2026', 'left', 0.4],
    ['goalie2026', 'centre', 0],
    ['goalie2026', 'right', -0.4],
  ] as const)(
    'runs the %s template: it guards its penalty line, following a ball on the %s',
    { timeout: 60_000 },
    async (template, _side, ballZ) => {
      // Starts at the centre spot facing +X, so it defends the −X goal.
      const r = await runSketch(SKETCH_TEMPLATES[template], 5, {
        robot: { x: 0, z: 0, yaw: 0 },
        ball: { x: -0.3, z: ballZ },
      });
      expect(r.outcome).toEqual({ kind: 'stopped' });
      expect(r.serial).toBe('Goalie ready\r\n');
      // Back in front of its own goal, on the penalty-area line, still facing +X.
      expect(r.pose.x).toBeGreaterThan(-r.inner.x + 0.2);
      expect(r.pose.x).toBeLessThan(-r.inner.x + 0.5);
      expect(Math.abs(r.pose.yaw)).toBeLessThan(0.1);
      // Sideways, it moves between the goal centre and the ball.
      if (ballZ === 0) {
        expect(Math.abs(r.pose.z)).toBeLessThan(0.1);
      } else {
        expect(r.pose.z * Math.sign(ballZ)).toBeGreaterThan(0.15);
        expect(r.pose.z * Math.sign(ballZ)).toBeLessThanOrEqual(Math.abs(ballZ));
      }
    },
  );

  it(
    'BufferedWhiteLineScanner: a line ahead whose angle wraps 359 → 0 is not a line crossing',
    { timeout: 60_000 },
    async () => {
      // On the 2026 side line, facing it (−Z) but turned 9° left, so the line reads ≈ 9°.
      // Turning clockwise sweeps the reading down through 0° to ≈ 340° while the robot stays
      // in bounds: the scanner must not reverse (a reversed reading has a negative distance).
      const sketch = [
        '#include <Jason.h>',
        '#include <BufferedWhiteLineScanner.h>',
        'BufferedWhiteLineScanner whiteLine;',
        'void setup() { robot.begin(); }',
        'void loop() {',
        '  whiteLine.scan();',
        '  robot.polar_ctrl(0, 0, 15);',
        '  Serial.print(whiteLine.getAngle());',
        "  Serial.print(' ');",
        '  Serial.println(whiteLine.getDistance());',
        '  delay(20);',
        '}',
        '',
      ].join('\n');
      const r = await runSketch(sketch, 0.5, { robot: { x: 0, z: -0.7, yaw: Math.PI / 2 + 0.15 } });
      expect(r.outcome).toEqual({ kind: 'stopped' });
      const readings = r.serial
        .trim()
        .split('\r\n')
        .map((line) => line.split(' ').map(Number) as [number, number]);
      const angles = readings.map(([angle]) => angle);
      expect(Math.min(...angles.filter((a) => a < 180))).toBeLessThan(20);
      expect(Math.min(...angles.filter((a) => a >= 180))).toBeLessThan(345);
      for (const [angle, distance] of readings) {
        expect(angle).not.toBe(361);
        expect(distance).toBeGreaterThan(0);
      }
    },
  );

  it(
    'Vector2d::cross is positive when the second vector is anticlockwise',
    { timeout: 60_000 },
    async () => {
      const sketch = [
        '#include <Jason.h>',
        '#include <Vector2d.h>',
        'void setup() {',
        '  Serial.println(Vector2d(1, 0).cross(Vector2d(0, 1)));',
        '  Serial.println(Vector2d::fromPolar(0, 2).cross(Vector2d::fromPolar(90, 3)));',
        '  Serial.println(Vector2d(2, 3).cross(Vector2d(4, 6)));',
        '}',
        'void loop() {}',
        '',
      ].join('\n');
      const r = await runSketch(sketch, 0.01);
      expect(r.serial).toBe('1.00\r\n-6.00\r\n0.00\r\n');
    },
  );
});
