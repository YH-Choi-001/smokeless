import { SensorFrame, defaultSimConfig, type BallType, type FieldEdition } from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { SimWorld } from './world';

async function make(edition: FieldEdition = '2026', ball?: BallType) {
  return SimWorld.create(
    defaultSimConfig({ fieldEdition: edition, ...(ball ? { ballType: ball } : {}) }),
  );
}
const uts = (w: SimWorld, slot: number, side: number) =>
  w.robotSensorFrame(slot)![SensorFrame.UTS + side]!;
const ir = (w: SimWorld, slot: number) => {
  const f = w.robotSensorFrame(slot)!;
  return {
    max: f[SensorFrame.IR_MAX_VAL]!,
    avg: f[SensorFrame.IR_AVG_VAL]!,
    angle: f[SensorFrame.IR_BALL_ANGLE]!,
  };
};
const analog = (w: SimWorld, slot: number) =>
  Array.from(w.robotSensorFrame(slot)!.subarray(SensorFrame.ANALOG, SensorFrame.ANALOG + 32));
const settle = (w: SimWorld, s = 0.1) => w.stepMany(Math.round(s / w.dt));

describe('ultrasonic', () => {
  it('measures the distance from each sensor to the walls', async () => {
    const w = await make('2026');
    w.placeBall(0.9, 0.7);
    // Facing +X, off the goals' axis (on it, the beam's lower edge echoes off the 10 cm goal).
    w.deployRobot(0, { x: 0, z: 0.6, yaw: 0 }); // beam (±10°) clears the 60 cm goal
    settle(w);
    const hx = w.field.innerLength / 2;
    const hz = w.field.innerWidth / 2;
    expect(uts(w, 0, 0)).toBeCloseTo((hx - 0.07) * 100, -0.5); // front wall
    expect(uts(w, 0, 3)).toBeCloseTo((hx - 0.07) * 100, -0.5); // back wall
    expect(uts(w, 0, 1)).toBeCloseTo((hz + 0.6 - 0.07) * 100, -0.5); // left = −Z when facing +X
    expect(uts(w, 0, 2)).toBeCloseTo((hz - 0.6 - 0.07) * 100, -0.5); // right = +Z
    w.dispose();
  });

  it('echoes off the goal when facing it (the 10 cm goal is within the beam)', async () => {
    const w = await make('2026');
    w.placeBall(0.9, 0.7);
    w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
    settle(w);
    const goalBack =
      w.field.spec.playLength / 2 - w.field.spec.lineWidth + w.field.spec.goal.innerDepth;
    expect(uts(w, 0, 0)).toBeCloseTo((goalBack - 0.07) * 100, -0.5);
    w.dispose();
  });

  it('has real readings after the first step following deployment or placement', async () => {
    const w = await make();
    w.placeBall(0.9, 0.7);
    w.deployRobot(0, { x: 0, z: 0.6, yaw: 0 });
    w.step();
    expect(uts(w, 0, 0)).toBeLessThan(888);
    w.placeRobot(0, { x: 0.5, z: 0.6, yaw: 0 }); // 50 cm closer to the front wall
    w.step();
    expect(uts(w, 0, 0)).toBeCloseTo((w.field.innerLength / 2 - 0.5 - 0.07) * 100, -0.5);
    w.dispose();
  });

  it('sees another robot and reports 888 when disabled', async () => {
    const w = await make();
    w.placeBall(0.9, 0.7);
    w.deployRobot(0, { x: -0.5, z: 0, yaw: 0 });
    w.deployRobot(1, { x: 0.1, z: 0, yaw: 0 }); // 60 cm ahead, centre to centre
    settle(w);
    // Front sensor (7 cm ahead of R0's centre) to R1's near side (10.5 cm before its centre).
    expect(uts(w, 0, 0)).toBeGreaterThan(40);
    expect(uts(w, 0, 0)).toBeLessThan(46);
    w.setUltrasonicEnabled(0, 0, false);
    expect(uts(w, 0, 0)).toBe(888);
    w.setUltrasonicEnabled(0, 0, true);
    settle(w);
    expect(uts(w, 0, 0)).toBeLessThan(46);
    w.dispose();
  });
});

describe('IR ring', () => {
  it.each(['large-ir', 'golf-ir'] as const)(
    'reads a held %s ball as "captured" straight ahead',
    async (ball) => {
      const w = await make('2026', ball);
      w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
      w.placeBall(w.robotGeometry.heldBallCenter.x, 0);
      settle(w);
      const r = ir(w, 0);
      expect(r.max).toBeGreaterThanOrEqual(240);
      expect(r.avg).toBeGreaterThan(70);
      expect(Math.min(r.angle, 360 - r.angle)).toBeLessThanOrEqual(5);
      w.dispose();
    },
  );

  it('tracks the ball bearing in the world and is occluded by another robot', async () => {
    const w = await make();
    w.deployRobot(0, { x: -0.6, z: 0, yaw: 0 });
    w.placeBall(-0.6, 0.5); // to R0's right (+Z): bearing 90°
    settle(w);
    expect(Math.abs(ir(w, 0).angle - 90)).toBeLessThanOrEqual(5);
    w.placeBall(0.4, 0); // 1 m ahead
    settle(w);
    const clear = ir(w, 0).max;
    w.deployRobot(1, { x: -0.1, z: 0, yaw: Math.PI }); // in between
    settle(w);
    expect(ir(w, 0).max).toBeLessThan(clear - 40);
    w.dispose();
  });
});

describe('grayscale', () => {
  it('reads white ≥ 512 over the boundary line and green < 512 elsewhere (2026)', async () => {
    const w = await make('2026');
    w.placeBall(0, 0);
    const sw = w.field.spec.playWidth / 2;
    // Robot facing +X with its centre 8 cm inside the line: the right-hand sensor (channel 8,
    // 90° clockwise = +Z) sits on the 2 cm white line.
    w.deployRobot(0, { x: 0.3, z: sw - 0.01 - 0.08, yaw: 0 });
    settle(w);
    const v = analog(w, 0);
    expect(v[8]).toBeGreaterThanOrEqual(512);
    expect(v[0]).toBeLessThan(512); // front
    expect(v[24]).toBeLessThan(512); // left
    expect(v.filter((x) => x >= 512).length).toBeLessThanOrEqual(5);
    w.dispose();
  });

  it('reads the 2018 black penalty line below the green carpet', async () => {
    const w = await make('2018');
    w.placeBall(0, 0);
    const gl = w.field.spec.playLength / 2;
    // Front sensor over the black front line of the +X penalty area (x = gl − 0.29).
    w.deployRobot(0, { x: gl - 0.29 - 0.08, z: 0, yaw: 0 });
    settle(w);
    const v = analog(w, 0);
    expect(v[0]).toBeLessThan(220);
    expect(v[16]).toBeGreaterThan(220); // back sensor on green
    expect(v[16]).toBeLessThan(512);
    w.dispose();
  });
});

describe('MPU-6050', () => {
  // A minute of simulated physics: ~2 s locally, ~8 s on a GitHub Actions runner.
  it(
    'drifts slowly (< 2° per minute) and follows rotation clockwise-positive',
    { timeout: 30_000 },
    async () => {
      const w = await make();
      w.placeBall(0.9, 0.7);
      w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
      settle(w, 60);
      const h = w.robotSensorFrame(0)![SensorFrame.HEADING]!;
      expect(Math.min(h, 360 - h)).toBeLessThan(2);
      w.placeRobot(0, { x: 0, z: 0, yaw: -Math.PI / 2 }); // 90° clockwise
      settle(w, 0.05);
      expect(w.robotSensorFrame(0)![SensorFrame.HEADING]!).toBeCloseTo(90, -0.5);
      w.dispose();
    },
  );
});

describe('gyro zeroed to a direction', () => {
  it('reads 0 facing the given direction, whatever the robot faces now', async () => {
    const w = await make();
    w.placeBall(0.9, 0.7);
    // The robot stands 30° counter-clockwise of +X; zero the heading facing +X (sim yaw 0).
    w.deployRobot(0, { x: 0, z: 0, yaw: Math.PI / 6 });
    settle(w, 0.05);
    w.resetRobotGyro(0, 0);
    settle(w, 0.05);
    const h = w.robotSensorFrame(0)![SensorFrame.HEADING]!;
    expect(Math.abs(h - 330)).toBeLessThan(1); // 30° anticlockwise = 330° clockwise
    w.placeRobot(0, { x: 0, z: 0, yaw: 0 });
    settle(w, 0.05);
    const h0 = w.robotSensorFrame(0)![SensorFrame.HEADING]!;
    expect(Math.min(h0, 360 - h0)).toBeLessThan(1);
    w.dispose();
  });
});

describe('gyro drift cleared (re-0°)', () => {
  it('keeps heading 0 where the robot started and drops the accumulated drift', async () => {
    const w = await make();
    w.placeBall(0.9, 0.7);
    w.deployRobot(0, { x: 0, z: 0, yaw: 0 }); // powers on facing +X: heading 0 = +X
    settle(w, 60); // let drift build up
    w.placeRobot(0, { x: 0, z: 0, yaw: -Math.PI / 2 }); // turned 90° clockwise
    settle(w, 0.05);
    const drifted = w.robotSensorFrame(0)![SensorFrame.HEADING]! - 90;
    expect(Math.abs(drifted)).toBeGreaterThan(0.4); // drift well above the 0.1° noise
    w.clearRobotGyroDrift(0);
    settle(w, 0.05);
    expect(Math.abs(w.robotSensorFrame(0)![SensorFrame.HEADING]! - 90)).toBeLessThan(0.35);
    w.dispose();
  });
});

describe('robot carried off and back', () => {
  it('keeps its MPU zero (heading reflects the real rotation) and reads no sensors while benched', async () => {
    const w = await make();
    w.placeBall(0.9, 0.7);
    w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
    settle(w, 0.05);
    w.benchRobot(0);
    expect(w.robotSensorFrame(0)).toBeNull();
    w.deployRobot(0, { x: 0.3, z: 0.3, yaw: Math.PI }); // put back facing the other way
    settle(w, 0.05);
    const h = w.robotSensorFrame(0)![SensorFrame.HEADING]!;
    expect(Math.abs(h - 180)).toBeLessThan(2);
    w.dispose();
  });
});

describe('sensor determinism', () => {
  it('produces identical sensor frames for identical runs', async () => {
    const run = async () => {
      const w = await make('2018', 'large-ir');
      w.deployRobot(0, { x: -0.4, z: 0.2, yaw: 0.3 });
      w.deployRobot(2, { x: 0.3, z: -0.2, yaw: 2 });
      w.setBallVelocity(0.8, -0.4);
      const frames: number[] = [];
      for (let i = 0; i < 5; i++) {
        settle(w, 0.2);
        frames.push(...w.robotSensorFrame(0)!, ...w.robotSensorFrame(2)!);
      }
      w.dispose();
      return frames;
    };
    expect(await run()).toEqual(await run());
  });
});
