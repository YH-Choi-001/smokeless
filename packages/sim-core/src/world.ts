import RAPIER, {
  type Collider,
  type EventQueue,
  type RigidBody,
  type World,
} from '@dimforge/rapier3d-deterministic-compat';
import {
  GRAVITY,
  ROBOT_PROFILE,
  ballColliderRestitution,
  buildFieldGeometry,
  buildMarkings,
  markingAt,
  type MarkingPrimitive,
  buildRobotGeometry,
  getBallSpec,
  getFieldSpec,
  type BallSpec,
  type ColliderTag,
  type FieldGeometry,
  type RobotGeometry,
  type SolidPrimitive,
} from '@rcj/field-specs';
import { SensorSuite, deriveSeed, type RayHit, type SensorWorld } from '@rcj/sensors';
import {
  ROBOT_SLOTS,
  RobotField,
  SNAPSHOT_LENGTH,
  SimConfigSchema,
  SnapshotIndex,
  SensorFrame,
  robotOffset,
  sensorOffset,
  type RobotCommand,
  type RobotPlacement,
  type RobotPose,
  type SimConfig,
  type SimEvent,
} from '@rcj/protocol';
import { SimRobot, applyMaterial, localToWorld, worldToLocal } from './robot';

let initPromise: Promise<void> | null = null;

/** Loads the Rapier WASM module once per JS realm (worker or Node process). */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Authoritative, headless physics world for one field (CLAUDE.md §2).
 * Fixed timestep; no wall-clock time and no unseeded randomness.
 */
export class SimWorld {
  readonly config: SimConfig;
  readonly field: FieldGeometry;
  readonly ball: BallSpec;
  /** Robot shape for this ball and rule set (capture-zone limits differ per rule set). */
  readonly robotGeometry: RobotGeometry;
  /** Fixed physics timestep (s). */
  readonly dt: number;

  private readonly world: World;
  private readonly events: EventQueue;
  private readonly ballBody: RigidBody;
  private readonly ballCollider: Collider;
  private readonly carpetColliders: Collider[] = [];
  private readonly tags = new Map<number, ColliderTag>();
  private readonly robots: (SimRobot | null)[] = Array.from({ length: ROBOT_SLOTS }, () => null);
  private readonly sensors: (SensorSuite | null)[] = Array.from(
    { length: ROBOT_SLOTS },
    () => null,
  );
  private readonly markings: MarkingPrimitive[];
  private readonly sensorViews: ({ robot: SimRobot; world: SensorWorld } | null)[] = Array.from(
    { length: ROBOT_SLOTS },
    () => null,
  );
  private _stepIndex = 0;

  static async create(config: SimConfig, robots: RobotPlacement[] = []): Promise<SimWorld> {
    await initPhysics();
    const world = new SimWorld(SimConfigSchema.parse(config));
    for (const r of robots) world.deployRobot(r.slot, r.pose);
    return world;
  }

  private constructor(config: SimConfig) {
    this.config = config;
    this.field = buildFieldGeometry(getFieldSpec(config.fieldEdition));
    this.ball = getBallSpec(config.ballType);
    this.robotGeometry = buildRobotGeometry(this.ball, config.ruleSet);
    this.markings = buildMarkings(this.field.spec);
    this.dt = 1 / config.physicsHz;

    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = this.dt;
    this.events = new RAPIER.EventQueue(true);

    for (const solid of this.field.solids) this.addStatic(solid);

    const r = this.ball.diameter / 2;
    this.ballBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(0, r, 0).setCcdEnabled(true),
    );
    this.ballCollider = this.world.createCollider(
      applyMaterial(
        RAPIER.ColliderDesc.ball(r)
          .setMass(this.ball.mass)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        'ball',
      ).setRestitution(ballColliderRestitution(this.ball.robotRestitution)),
      this.ballBody,
    );
  }

  get stepIndex(): number {
    return this._stepIndex;
  }

  get simTime(): number {
    return this._stepIndex * this.dt;
  }

  /** Simulation time in whole microseconds (exact for integer µs timesteps). */
  get simTimeUs(): number {
    return Math.round((this._stepIndex * 1e6) / this.config.physicsHz);
  }

  get ballRadius(): number {
    return this.ball.diameter / 2;
  }

  /** Advances one fixed step and returns the physics events it produced. */
  step(): SimEvent[] {
    const out: SimEvent[] = [];
    for (const robot of this.robots) {
      if (!robot) continue;
      robot.applyDrive(this.dt);
      this.applyKicker(robot, out);
      this.applyDribbler(robot);
    }
    this.applyRollingResistance();
    this.world.step(this.events);
    this._stepIndex++;
    this.updateSensors();

    const ballHandle = this.ballCollider.handle;
    this.events.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const other = h1 === ballHandle ? h2 : h2 === ballHandle ? h1 : null;
      if (other === null) return;
      const tag = this.tags.get(other);
      if (tag?.kind === 'goalBack') {
        out.push({ kind: 'ballTouchedGoalBack', goal: tag.goal, simTime: this.simTime });
      }
    });
    return out;
  }

  /** Advances `n` steps; returns all events in order. */
  stepMany(n: number): SimEvent[] {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) out.push(...this.step());
    return out;
  }

  /** Puts the ball at rest on the floor at (x, z), clamped inside the walls. */
  placeBall(x: number, z: number): void {
    const r = this.ballRadius;
    const hx = this.field.innerLength / 2 - r;
    const hz = this.field.innerWidth / 2 - r;
    const cx = Math.max(-hx, Math.min(hx, x));
    const cz = Math.max(-hz, Math.min(hz, z));
    this.ballBody.setTranslation({ x: cx, y: r + this.groundHeightAt(cx, cz) + 1e-4, z: cz }, true);
    this.ballBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  resetBall(): void {
    this.placeBall(0, 0);
  }

  /** Sets the ball's horizontal velocity (m/s), keeping its spin. Stand-in for kicks. */
  setBallVelocity(vx: number, vz: number): void {
    const v = this.ballBody.linvel();
    this.ballBody.setLinvel({ x: vx, y: v.y, z: vz }, true);
  }

  ballPosition(): Vec3Like {
    const p = this.ballBody.translation();
    return { x: p.x, y: p.y, z: p.z };
  }

  ballVelocity(): Vec3Like {
    const v = this.ballBody.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  // ---- Robots -------------------------------------------------------------------------------

  deployRobot(slot: number, pose: RobotPose): void {
    checkSlot(slot);
    if (this.robots[slot]) {
      this.robots[slot]!.setPose(pose);
      this.sensors[slot]?.invalidate();
      return;
    }
    this.robots[slot] = new SimRobot(this.world, this.robotGeometry, slot, pose);
    // A robot carried off and back keeps its sensors (the MPU stays powered and keeps its zero).
    // Noise and calibration spread are seeded per robot slot (deterministic).
    if (!this.sensors[slot]) {
      this.sensors[slot] = new SensorSuite(deriveSeed(this.config.seed, slot));
      this.sensors[slot]!.update(this.simTimeUs, this.sensorWorld(slot));
    }
    // Ray casts only see the new robot after a physics step: re-sample on the next one.
    this.sensors[slot]!.invalidate();
  }

  benchRobot(slot: number): void {
    checkSlot(slot);
    this.robots[slot]?.dispose(this.world);
    this.robots[slot] = null;
  }

  /** Latest sensor values of a deployed robot (@rcj/protocol SensorFrame), or null. */
  robotSensorFrame(slot: number): Float64Array | null {
    checkSlot(slot);
    return this.robots[slot] ? (this.sensors[slot]?.frame ?? null) : null;
  }

  /** Raw IR channel values (12) of a deployed robot, for debugging. */
  robotIrChannels(slot: number): Float64Array | null {
    checkSlot(slot);
    return this.robots[slot] ? (this.sensors[slot]?.irChannels ?? null) : null;
  }

  /**
   * MPU reset: from now on heading 0 is `zeroYaw` (sim yaw; default the robot's current
   * orientation, as at power-on), and the drift starts again from zero.
   */
  resetRobotGyro(slot: number, zeroYaw?: number): void {
    const robot = this.robot(slot);
    if (robot) this.sensors[slot]?.resetGyro(zeroYaw ?? robot.yaw, this.simTimeUs);
  }

  /** re-0°: clears the MPU's accumulated drift, keeping the heading 0 it was zeroed to. */
  clearRobotGyroDrift(slot: number): void {
    if (this.robot(slot)) this.sensors[slot]?.clearGyroDrift(this.simTimeUs);
  }

  setUltrasonicEnabled(slot: number, side: number, enabled: boolean): void {
    checkSlot(slot);
    this.sensors[slot]?.setUltrasonicEnabled(side, enabled);
  }

  placeRobot(slot: number, pose: RobotPose): void {
    this.robot(slot)?.setPose(pose);
    this.sensors[slot]?.invalidate();
  }

  setRobotCommand(slot: number, command: RobotCommand): void {
    const robot = this.robot(slot);
    if (robot) robot.command = command;
  }

  /** Pose (x, y, z, yaw) of a deployed robot, or null. */
  robotPose(slot: number): (RobotPose & { y: number }) | null {
    return this.robot(slot)?.pose() ?? null;
  }

  robotVelocity(slot: number): { x: number; z: number; yawRate: number } | null {
    const robot = this.robot(slot);
    if (!robot) return null;
    const v = robot.body.linvel();
    return { x: v.x, z: v.z, yawRate: robot.body.angvel().y };
  }

  /** Ball centre in a robot's local frame (x = front, z = right), or null. */
  ballInRobotFrame(slot: number): { x: number; y: number; z: number } | null {
    const pose = this.robotPose(slot);
    if (!pose) return null;
    const b = this.ballBody.translation();
    const l = worldToLocal(pose.yaw, b.x - pose.x, b.z - pose.z);
    return { x: l.x, y: b.y - pose.y, z: l.z };
  }

  deployedSlots(): number[] {
    return this.robots.flatMap((r, i) => (r ? [i] : []));
  }

  private robot(slot: number): SimRobot | null {
    checkSlot(slot);
    return this.robots[slot] ?? null;
  }

  /**
   * Fires on the rising edge of the kicker command once recharged (A21). If the ball is in front
   * of the plunger, its forward speed relative to the robot is raised by impulse / ball mass
   * (a solenoid delivers roughly fixed momentum); the robot takes the recoil.
   */
  private applyKicker(robot: SimRobot, out: SimEvent[]): void {
    const firing = robot.command.kicker && !robot.prevKicker;
    robot.prevKicker = robot.command.kicker;
    if (!firing || this.simTime - robot.lastKickTime < ROBOT_PROFILE.kicker.rechargeTime) return;
    robot.lastKickTime = this.simTime;

    const local = this.ballInRobotFrame(robot.slot)!;
    const { restX, stroke, halfWidth } = robot.geometry.kicker;
    const rear = local.x - this.ballRadius;
    const inReach =
      rear >= restX - 0.005 &&
      rear <= restX + stroke &&
      Math.abs(local.z) <= halfWidth &&
      local.y <= this.ballRadius + 0.01;
    if (!inReach) return;

    const yaw = robot.yaw;
    const fwd = localToWorld(yaw, 1, 0);
    const b = this.ballBody.translation();
    const vb = this.ballBody.linvel();
    const vr = robot.pointVelocity(b.x, b.z);
    const target = vr.x * fwd.x + vr.z * fwd.z + ROBOT_PROFILE.kicker.impulse / this.ball.mass;
    const current = vb.x * fwd.x + vb.z * fwd.z;
    if (target <= current) return;
    const j = this.ball.mass * (target - current);
    this.ballBody.applyImpulse({ x: fwd.x * j, y: 0, z: fwd.z * j }, true);
    robot.body.applyImpulseAtPoint({ x: -fwd.x * j, y: 0, z: -fwd.z * j }, b, true);
    out.push({ kind: 'kick', slot: robot.slot, simTime: this.simTime });
  }

  /**
   * Dribbler drum friction (A9, A22). Rapier treats the drum as a frictionless surface; here we
   * apply friction against the *moving* drum surface: the drum surface at the contact moves
   * back-and-down (backspin on the ball) at a speed ∝ the dribbler command, plus the robot's
   * own velocity. The impulse removes the tangential slip, capped by μ·N.
   */
  private applyDribbler(robot: SimRobot): void {
    // ASSUMPTION(A22): an unpowered drum free-wheels on its bearings and never grips the ball.
    if (robot.command.dribbler <= 0) return;

    const { dribbler: cfg } = ROBOT_PROFILE;
    const pose = robot.pose();
    const yaw = pose.yaw;
    const d = robot.geometry.drum;
    const dc = localToWorld(yaw, d.center.x, d.center.z);
    const drumCenter = { x: pose.x + dc.x, y: pose.y + d.center.y, z: pose.z + dc.z };
    const b = this.ballBody.translation();
    // Contact normal from the drum axis to the ball centre (axial component removed).
    const axis = localToWorld(yaw, 0, 1);
    const axisW = { x: axis.x, y: 0, z: axis.z };
    const rel = { x: b.x - drumCenter.x, y: b.y - drumCenter.y, z: b.z - drumCenter.z };
    const along = rel.x * axisW.x + rel.z * axisW.z;
    const radial = { x: rel.x - along * axisW.x, y: rel.y, z: rel.z - along * axisW.z };
    // The drum is a sensor (compliant mount), so contact is geometric: the ball must be within
    // the rubber's squish range of the drum surface and within the drum's length.
    const gap = Math.hypot(radial.x, radial.y, radial.z) - d.radius - this.ballRadius;
    if (gap > DRUM_SQUISH || Math.abs(along) > d.halfLength) return;
    const n = normalize(radial);
    const contact = {
      x: drumCenter.x + n.x * d.radius + along * axisW.x,
      y: drumCenter.y + n.y * d.radius,
      z: drumCenter.z + n.z * d.radius + along * axisW.z,
    };
    // Backspin direction of the drum surface: n × axis (see docs/robot-api.md §1, Dribbler).
    const t = cross(n, axisW);
    const surfaceSpeed = clamp01(robot.command.dribbler / 255) * cfg.maxSurfaceSpeed;
    const vr = robot.pointVelocity(contact.x, contact.z);
    const vDrum = {
      x: vr.x + t.x * surfaceSpeed,
      y: t.y * surfaceSpeed,
      z: vr.z + t.z * surfaceSpeed,
    };

    const vb = this.ballBody.linvel();
    const wb = this.ballBody.angvel();
    const rc = { x: contact.x - b.x, y: contact.y - b.y, z: contact.z - b.z };
    const spin = cross(wb, rc);
    const vBall = { x: vb.x + spin.x, y: vb.y + spin.y, z: vb.z + spin.z };

    let slip = { x: vDrum.x - vBall.x, y: vDrum.y - vBall.y, z: vDrum.z - vBall.z };
    const sn = slip.x * n.x + slip.y * n.y + slip.z * n.z;
    slip = { x: slip.x - sn * n.x, y: slip.y - sn * n.y, z: slip.z - sn * n.z };

    // Effective mass of a solid sphere at its surface for tangential impulses: 2m/7.
    const mEff = (2 * this.ball.mass) / 7;
    let j = { x: mEff * slip.x, y: mEff * slip.y, z: mEff * slip.z };
    const cap = cfg.mu * cfg.preloadN * this.dt;
    const mag = Math.hypot(j.x, j.y, j.z);
    if (mag > cap) j = { x: (j.x * cap) / mag, y: (j.y * cap) / mag, z: (j.z * cap) / mag };
    this.ballBody.applyImpulseAtPoint(j, contact, true);
    robot.body.applyImpulseAtPoint({ x: -j.x, y: -j.y, z: -j.z }, contact, true);
  }

  /** Packs the renderer-facing state (layout: @rcj/protocol SnapshotIndex). */
  writeSnapshot(out: Float32Array = new Float32Array(SNAPSHOT_LENGTH)): Float32Array {
    const p = this.ballBody.translation();
    const q = this.ballBody.rotation();
    const v = this.ballBody.linvel();
    out[SnapshotIndex.simTime] = this.simTime;
    out[SnapshotIndex.stepIndex] = this._stepIndex;
    out.set([p.x, p.y, p.z], SnapshotIndex.ballPos);
    out.set([q.x, q.y, q.z, q.w], SnapshotIndex.ballQuat);
    out.set([v.x, v.y, v.z], SnapshotIndex.ballLinVel);
    for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
      const base = robotOffset(slot);
      const robot = this.robots[slot];
      if (!robot) {
        out[base + RobotField.present] = 0;
        continue;
      }
      const pose = robot.pose();
      const rv = robot.body.linvel();
      out[base + RobotField.present] = 1;
      out[base + RobotField.x] = pose.x;
      out[base + RobotField.y] = pose.y;
      out[base + RobotField.z] = pose.z;
      out[base + RobotField.yaw] = pose.yaw;
      out[base + RobotField.kicker] = robot.command.kicker ? 1 : 0;
      out[base + RobotField.dribbler] = clamp01(robot.command.dribbler / 255);
      out[base + RobotField.speed] = Math.hypot(rv.x, rv.z);
      const suite = this.sensors[slot];
      if (suite) {
        out.set(suite.frame, sensorOffset(slot));
        out.set(suite.irChannels, sensorOffset(slot) + SensorFrame.LENGTH);
      }
    }
    return out;
  }

  dispose(): void {
    this.events.free();
    this.world.free();
  }

  private addStatic(solid: SolidPrimitive): void {
    let desc: RAPIER.ColliderDesc | null;
    if (solid.kind === 'box') {
      const { center: c, halfExtents: h } = solid;
      desc = RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z);
    } else {
      desc = RAPIER.ColliderDesc.convexHull(
        new Float32Array(solid.vertices.flatMap((v) => [v.x, v.y, v.z])),
      );
    }
    if (!desc) throw new Error(`Could not build collider for ${solid.id}`);
    applyMaterial(desc, solid.physics);
    if (solid.tag) desc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(desc);
    if (solid.tag) this.tags.set(collider.handle, solid.tag);
    if (solid.physics === 'carpet') this.carpetColliders.push(collider);
  }

  /**
   * Rapier has no rolling resistance (CLAUDE.md §4), so while the ball touches the carpet we
   * remove c_rr·g·dt of speed per step, scaling spin by the same factor to keep it rolling.
   */
  private applyRollingResistance(): void {
    if (!this.touchesCarpet()) return;
    const v = this.ballBody.linvel();
    const w = this.ballBody.angvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    // a = c₀·g + k·v: constant carpet resistance plus a speed-proportional pile loss (A11).
    const decel = (s: number) => this.ball.rollingResistance * GRAVITY + this.ball.rollingDrag * s;
    const dv = decel(speed) * this.dt;
    if (speed > 1e-9) {
      const k = Math.max(0, speed - dv) / speed;
      this.ballBody.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      this.ballBody.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
    } else {
      // Pure spin in place: decay it at the same rate expressed at the contact point.
      const spin = Math.hypot(w.x, w.y, w.z) * this.ballRadius;
      if (spin > 1e-9) {
        const k = Math.max(0, spin - decel(spin) * this.dt) / spin;
        this.ballBody.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
      }
    }
  }

  private updateSensors(): void {
    const t = this.simTimeUs;
    for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
      const suite = this.sensors[slot];
      if (suite && this.robots[slot]) suite.update(t, this.sensorWorld(slot));
    }
  }

  /**
   * The world as seen by one robot's sensors (rays ignore that robot itself). One reusable object
   * per slot, refreshed in place each step (no per-tick allocation, CLAUDE.md §4).
   */
  private sensorWorld(slot: number): SensorWorld {
    const robot = this.robots[slot]!;
    let view = this.sensorViews[slot];
    if (!view || view.robot !== robot) {
      const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
      const world: SensorWorld = {
        pose: { x: 0, y: 0, z: 0, yaw: 0 },
        ball: {
          x: 0,
          y: 0,
          z: 0,
          radius: this.ballRadius,
          color: this.ball.type === 'golf-ir' ? 'orange' : 'grey',
        },
        castRay: (origin, dir, maxDistance): RayHit | null => {
          ray.origin = origin;
          ray.dir = dir;
          const hit = this.world.castRayAndGetNormal(
            ray,
            maxDistance,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            undefined,
            robot.body,
          );
          if (!hit) return null;
          const parent = hit.collider.parent();
          const kind: RayHit['kind'] =
            parent && parent.handle === this.ballBody.handle
              ? 'ball'
              : parent && parent.isDynamic()
                ? 'robot'
                : 'static';
          return { distance: hit.timeOfImpact, normal: hit.normal, kind };
        },
        markingAt: (x, z) => markingAt(this.markings, x, z),
      };
      view = { robot, world };
      this.sensorViews[slot] = view;
    }
    const p = robot.body.translation();
    const b = this.ballBody.translation();
    const w = view.world;
    w.pose.x = p.x;
    w.pose.y = p.y;
    w.pose.z = p.z;
    w.pose.yaw = robot.yaw;
    w.ball.x = b.x;
    w.ball.y = b.y;
    w.ball.z = b.z;
    return w;
  }

  private touchesCarpet(): boolean {
    for (const c of this.carpetColliders) {
      let touching = false;
      this.world.contactPair(this.ballCollider, c, (manifold) => {
        if (manifold.numContacts() > 0) touching = true;
      });
      if (touching) return true;
    }
    return false;
  }

  /** Floor height under (x, z), including the wedge slope near the walls. */
  private groundHeightAt(x: number, z: number): number {
    const { base, rise } = this.field.spec.wedge;
    const d = Math.min(
      this.field.innerLength / 2 - Math.abs(x),
      this.field.innerWidth / 2 - Math.abs(z),
    );
    return d < base ? rise * (1 - d / base) : 0;
  }
}

/** How far (m) the drum rubber can reach to grip a ball (compression range). ASSUMPTION(A22). */
const DRUM_SQUISH = 0.002;

function checkSlot(slot: number): void {
  if (!Number.isInteger(slot) || slot < 0 || slot >= ROBOT_SLOTS) {
    throw new Error(`Robot slot must be an integer in [0, ${ROBOT_SLOTS - 1}], got ${slot}`);
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

type V3 = { x: number; y: number; z: number };

function cross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function normalize(v: V3): V3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
