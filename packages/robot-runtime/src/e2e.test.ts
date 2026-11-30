import { SketchCompiler } from '@rcj/compiler';
import {
  ActuatorFrame,
  SensorFrame,
  actuatorFrameIndex,
  defaultSimConfig,
  initialActuatorFrame,
  sensorFrameIndex,
  simYawToStudentDeg,
} from '@rcj/protocol';
import { SimWorld, commandFromActuators, writeSensorFrame } from '@rcj/sim-core';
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

/** Runs a sketch on robot slot 0 for `seconds` of sim time, headless and single-threaded. */
async function runSketch(source: string, seconds: number) {
  const module = await build(source);
  const world = await SimWorld.create(defaultSimConfig({ fieldEdition: '2026' }));
  world.placeBall(0.9, 0.7);
  world.deployRobot(0, { x: -0.9, z: 0, yaw: 0 });
  const sensors = new Float64Array(SensorFrame.LENGTH);
  const actuators = initialActuatorFrame();
  const channel = new DirectChannel(
    {
      simTimeUs: () => world.simTimeUs,
      step: () => {
        world.setRobotCommand(0, commandFromActuators(actuators));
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

  it('an empty loop() still advances virtual time (no hang)', { timeout: 60_000 }, async () => {
    const r = await runSketch('void setup() {}\nvoid loop() {}\n', 0.2);
    expect(r.outcome).toEqual({ kind: 'stopped' });
    expect(r.simTime).toBeGreaterThanOrEqual(0.2);
  });
});
