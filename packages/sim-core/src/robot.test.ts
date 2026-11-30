import { ROBOT_PROFILE, getBallSpec, getRobotLimits, wheelMaxSpeed } from '@rcj/field-specs';
import {
  IDLE_COMMAND,
  defaultSimConfig,
  simYawToStudentDeg,
  type BallType,
  type MotorSpeeds,
  type RuleSet,
} from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { jasonPolarCtrl, jasonRectCtrl } from './jason';
import { SimWorld } from './world';

const VMAX = wheelMaxSpeed();

async function arena(opts: { ruleSet?: RuleSet; ball?: BallType; edition?: '2018' | '2026' } = {}) {
  const edition = opts.edition ?? '2026';
  const w = await SimWorld.create(
    defaultSimConfig({
      fieldEdition: edition,
      ruleSet: opts.ruleSet ?? edition,
      ...(opts.ball ? { ballType: opts.ball } : {}),
    }),
  );
  w.placeBall(0.9, 0.7); // park the ball out of the way
  return w;
}

const drive = (
  w: SimWorld,
  slot: number,
  motors: MotorSpeeds,
  extra: Partial<typeof IDLE_COMMAND> = {},
) => w.setRobotCommand(slot, { ...IDLE_COMMAND, ...extra, motors });

const run = (w: SimWorld, seconds: number) => w.stepMany(Math.round(seconds / w.dt));

describe('Jason motion maths', () => {
  it('matches Jason rect_ctrl / polar_ctrl outputs (truncation, clamping, motor order)', () => {
    expect(jasonRectCtrl(0, 255, 0)).toEqual([180, -180, -180, 180]);
    expect(jasonRectCtrl(255, 0, 0)).toEqual([180, 180, -180, -180]);
    expect(jasonRectCtrl(0, 0, 50)).toEqual([50, 50, 50, 50]);
    expect(jasonRectCtrl(255, 255, 100)).toEqual([255, 100, -255, 100]);
    expect(jasonPolarCtrl(0, 255, 0)).toEqual(jasonRectCtrl(0, 255, 0));
    expect(jasonPolarCtrl(90, 200, 0)).toEqual([141, 141, -141, -141]);
  });
});

describe('omni-drive calibration', () => {
  it('rect_ctrl(0, 255, 0) drives straight forward at the motor no-load speed', async () => {
    const w = await arena();
    w.deployRobot(0, { x: -0.95, z: 0, yaw: 0 });
    drive(w, 0, jasonRectCtrl(0, 255, 0));
    run(w, 0.7);
    const v = w.robotVelocity(0)!;
    expect(v.x).toBeCloseTo(VMAX, 1); // 2.57 m/s along +X (the robot's front)
    expect(Math.abs(v.z)).toBeLessThan(0.02);
    expect(Math.abs(w.robotPose(0)!.yaw)).toBeLessThan(1e-3);
    w.dispose();
  });

  it('rect_ctrl(255, 0, 0) strafes to the robot’s right', async () => {
    const w = await arena();
    w.deployRobot(0, { x: 0, z: -0.7, yaw: 0 });
    drive(w, 0, jasonRectCtrl(255, 0, 0));
    run(w, 0.55);
    const v = w.robotVelocity(0)!;
    // Facing +X, the robot's right is +Z.
    expect(v.z).toBeGreaterThan(0.9 * VMAX);
    expect(Math.abs(v.x)).toBeLessThan(0.05);
    w.dispose();
  });

  it('positive rotation turns clockwise (student heading increases) at v/r', async () => {
    const w = await arena();
    w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
    drive(w, 0, [40, 40, 40, 40]);
    run(w, 0.3);
    const v = w.robotVelocity(0)!;
    const expected = ((40 / 255) * VMAX) / ROBOT_PROFILE.wheel.contactRadius;
    expect(-v.yawRate).toBeCloseTo(expected, 0); // CCW-positive sim yaw → negative
    const heading = simYawToStudentDeg(w.robotPose(0)!.yaw);
    expect(heading).toBeGreaterThan(0);
    expect(heading).toBeLessThan(180);
    w.dispose();
  });

  it('acceleration is traction-limited (≈ μ·g), not instantaneous', async () => {
    const w = await arena();
    w.deployRobot(0, { x: -0.8, z: 0, yaw: 0 });
    drive(w, 0, jasonRectCtrl(0, 255, 0));
    let t = 0;
    while (w.robotVelocity(0)!.x < 2.0 && t < 2) {
      w.step();
      t += w.dt;
    }
    // 4 wheels at 45° → forward force ≤ 4·μN·cos45 → a ≤ μ·g·0.707 ≈ 6.9 m/s²
    const aMax = ROBOT_PROFILE.drive.tractionMu * 9.81 * Math.SQRT1_2;
    expect(t).toBeGreaterThan(2.0 / aMax - 0.02);
    expect(t).toBeLessThan(0.6);
    w.dispose();
  });

  it('stops at the wall without passing through it', async () => {
    const w = await arena();
    w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
    drive(w, 0, jasonRectCtrl(0, 255, 0));
    let maxX = -Infinity;
    for (let i = 0; i < Math.round(2 / w.dt); i++) {
      w.step();
      maxX = Math.max(maxX, w.robotPose(0)!.x);
    }
    expect(maxX + 0.105).toBeLessThanOrEqual(w.field.innerLength / 2 + 0.002);
    w.dispose();
  });

  it('two equal robots pushing head-on reach a stalemate', async () => {
    const w = await arena();
    w.deployRobot(0, { x: -0.3, z: 0, yaw: 0 });
    w.deployRobot(1, { x: 0.3, z: 0, yaw: Math.PI });
    drive(w, 0, jasonRectCtrl(0, 255, 0));
    drive(w, 1, jasonRectCtrl(0, 255, 0));
    run(w, 2);
    const a = w.robotPose(0)!;
    const b = w.robotPose(1)!;
    expect(Math.abs((a.x + b.x) / 2)).toBeLessThan(0.05);
    expect(b.x - a.x).toBeGreaterThan(0.18); // in contact, not interpenetrating
    w.dispose();
  });

  it('pushes the ball ahead when driving into it', async () => {
    const w = await arena();
    w.placeBall(0, 0);
    w.deployRobot(0, { x: -0.3, z: 0, yaw: 0 });
    drive(w, 0, jasonRectCtrl(0, 120, 0));
    run(w, 1);
    expect(w.ballPosition().x).toBeGreaterThan(0.3);
    w.dispose();
  });
});

const combos = (['2018', '2026'] as const).flatMap((ruleSet) =>
  (['large-ir', 'golf-ir'] as const).map((ball) => ({ ruleSet, ball })),
);

/** Puts the ball in the robot's notch at the held position. */
function placeBallInNotch(w: SimWorld, slot: number) {
  const pose = w.robotPose(slot)!;
  const held = w.robotGeometry.heldBallCenter;
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  w.placeBall(pose.x + c * held.x, pose.z - s * held.x);
}

describe('dribbler', () => {
  it.each(combos)(
    'holds the ball while turning on the spot ($ruleSet, $ball)',
    async ({ ruleSet, ball }) => {
      const w = await arena({ ruleSet, ball });
      w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
      placeBallInNotch(w, 0);
      drive(w, 0, [0, 0, 0, 0], { dribbler: 255 });
      run(w, 0.3);
      drive(w, 0, [12, 12, 12, 12], { dribbler: 255 }); // ≈ 1.6 rad/s clockwise
      run(w, 1.5);
      const local = w.ballInRobotFrame(0)!;
      const held = w.robotGeometry.heldBallCenter;
      expect(Math.hypot(local.x - held.x, local.z)).toBeLessThan(0.015);
      w.dispose();
    },
  );

  it.each([255, 0])(
    'reversing at 0.5 m/s with dribbler %i: keeps the ball only when spinning',
    async (dribbler) => {
      const w = await arena({ ball: 'golf-ir' });
      w.deployRobot(0, { x: 0.3, z: 0, yaw: 0 });
      placeBallInNotch(w, 0);
      drive(w, 0, [0, 0, 0, 0], { dribbler });
      run(w, 0.3);
      drive(w, 0, jasonRectCtrl(0, -70, 0), { dribbler }); // ≈ 0.5 m/s backwards
      run(w, 1);
      const local = w.ballInRobotFrame(0)!;
      const held = w.robotGeometry.heldBallCenter;
      const drift = Math.hypot(local.x - held.x, local.z);
      if (dribbler > 0) expect(drift).toBeLessThan(0.015);
      else expect(drift).toBeGreaterThan(0.1);
      w.dispose();
    },
  );

  it.each(combos)(
    'never pulls the ball deeper than the capture zone ($ruleSet, $ball)',
    async ({ ruleSet, ball }) => {
      const w = await arena({ ruleSet, ball });
      w.deployRobot(0, { x: 0, z: 0, yaw: 0 });
      placeBallInNotch(w, 0);
      drive(w, 0, [0, 0, 0, 0], { dribbler: 255 });
      let maxPenetration = 0;
      for (let i = 0; i < Math.round(1 / w.dt); i++) {
        w.step();
        const local = w.ballInRobotFrame(0)!;
        maxPenetration = Math.max(
          maxPenetration,
          w.robotGeometry.notch.hullEdgeX - (local.x - w.ballRadius),
        );
      }
      expect(maxPenetration).toBeLessThanOrEqual(getRobotLimits(ruleSet).captureZoneDepth + 0.001);
      w.dispose();
    },
  );
});

describe('kicker', () => {
  it.each(combos)(
    'launches a held ball at impulse / mass, once per recharge ($ruleSet, $ball)',
    async ({ ruleSet, ball }) => {
      const w = await arena({ ruleSet, ball });
      w.deployRobot(0, { x: -0.5, z: 0, yaw: 0 });
      placeBallInNotch(w, 0);
      run(w, 0.6); // let the ball settle and the kicker recharge
      drive(w, 0, [0, 0, 0, 0], { kicker: true });
      const events = w.stepMany(2);
      expect(events.filter((e) => e.kind === 'kick')).toHaveLength(1);
      // Launch speed = impulse / mass, minus a little drag from the idle drum as the ball leaves.
      const launch = ROBOT_PROFILE.kicker.impulse / getBallSpec(ball).mass;
      expect(w.ballVelocity().x).toBeGreaterThan(0.9 * launch);
      expect(w.ballVelocity().x).toBeLessThanOrEqual(launch + 1e-6);
      // Re-triggering immediately does nothing (still recharging).
      drive(w, 0, [0, 0, 0, 0], { kicker: false });
      w.step();
      drive(w, 0, [0, 0, 0, 0], { kicker: true });
      expect(w.stepMany(2).filter((e) => e.kind === 'kick')).toHaveLength(0);
      w.dispose();
    },
  );

  it('does not kick a ball that is out of reach', async () => {
    const w = await arena();
    w.deployRobot(0, { x: -0.5, z: 0, yaw: 0 });
    w.placeBall(0, 0); // 50 cm ahead
    run(w, 0.6);
    drive(w, 0, [0, 0, 0, 0], { kicker: true });
    w.stepMany(5);
    expect(Math.hypot(w.ballVelocity().x, w.ballVelocity().z)).toBeLessThan(0.01);
    w.dispose();
  });

  it.each(['large-ir', 'golf-ir'] as const)(
    'passes the 2026 kicker power test with the default kick speed (%s)',
    async (ball) => {
      // 2026 rules App. A: robot inside a goal touching its back wall kicks into the opposite
      // goal; after bouncing off that goal, the ball must not reach the kicker's goal back wall.
      const w = await arena({ ball });
      const spec = w.field.spec;
      const backInner = spec.playLength / 2 - spec.lineWidth + spec.goal.innerDepth;
      const ownGoal = spec.yellowGoalSide === -1 ? 'yellow' : 'blue';
      w.deployRobot(0, { x: -backInner + 0.105 + 0.001, z: 0, yaw: 0 });
      placeBallInNotch(w, 0);
      run(w, 0.6);
      drive(w, 0, [0, 0, 0, 0], { kicker: true });
      w.stepMany(2);
      run(w, 0.3);
      w.benchRobot(0); // the robot is lifted out after the kick
      const events = w.stepMany(Math.round(15 / w.dt));
      const hits = events.filter((e) => e.kind === 'ballTouchedGoalBack');
      expect(hits.map((e) => e.kind === 'ballTouchedGoalBack' && e.goal)).toContain(
        ownGoal === 'yellow' ? 'blue' : 'yellow',
      );
      expect(hits.some((e) => e.kind === 'ballTouchedGoalBack' && e.goal === ownGoal)).toBe(false);
      w.dispose();
    },
  );
});

describe('robots: determinism', () => {
  it('replays bit-identically with robots, dribbler and kicks', async () => {
    const once = async () => {
      const w = await arena({ ball: 'large-ir', edition: '2018' });
      w.deployRobot(0, { x: -0.4, z: 0.1, yaw: 0.2 });
      w.deployRobot(2, { x: 0.4, z: -0.1, yaw: Math.PI });
      w.placeBall(0, 0);
      const out: number[] = [];
      for (let k = 0; k < 6; k++) {
        drive(w, 0, jasonPolarCtrl(k * 30, 200, 10), { dribbler: 200, kicker: k % 2 === 1 });
        drive(w, 2, jasonRectCtrl(100, 150, -20));
        w.stepMany(300);
        out.push(...w.writeSnapshot());
      }
      w.dispose();
      return out;
    };
    expect(await once()).toEqual(await once());
  });
});
