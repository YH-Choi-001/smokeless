import RAPIER, {
  type Collider,
  type EventQueue,
  type RigidBody,
  type World,
} from '@dimforge/rapier3d-deterministic-compat';
import {
  BALL_ROLLING_RESISTANCE,
  GRAVITY,
  PHYSICS_MATERIALS,
  buildFieldGeometry,
  getBallSpec,
  getFieldSpec,
  type BallSpec,
  type ColliderTag,
  type FieldGeometry,
  type SolidPrimitive,
} from '@rcj/field-specs';
import {
  SNAPSHOT_LENGTH,
  SimConfigSchema,
  SnapshotIndex,
  type SimConfig,
  type SimEvent,
} from '@rcj/protocol';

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
  /** Fixed physics timestep (s). */
  readonly dt: number;

  private readonly world: World;
  private readonly events: EventQueue;
  private readonly ballBody: RigidBody;
  private readonly ballCollider: Collider;
  private readonly carpetColliders: Collider[] = [];
  private readonly tags = new Map<number, ColliderTag>();
  private _stepIndex = 0;

  static async create(config: SimConfig): Promise<SimWorld> {
    await initPhysics();
    return new SimWorld(SimConfigSchema.parse(config));
  }

  private constructor(config: SimConfig) {
    this.config = config;
    this.field = buildFieldGeometry(getFieldSpec(config.fieldEdition));
    this.ball = getBallSpec(config.ballType);
    this.dt = 1 / config.physicsHz;

    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = this.dt;
    this.events = new RAPIER.EventQueue(true);

    for (const solid of this.field.solids) this.addStatic(solid);

    const r = this.ball.diameter / 2;
    const ballMat = PHYSICS_MATERIALS.ball;
    this.ballBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(0, r, 0).setCcdEnabled(true),
    );
    this.ballCollider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(r)
        .setMass(this.ball.mass)
        .setFriction(ballMat.friction)
        .setRestitution(ballMat.restitution)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      this.ballBody,
    );
  }

  get stepIndex(): number {
    return this._stepIndex;
  }

  get simTime(): number {
    return this._stepIndex * this.dt;
  }

  get ballRadius(): number {
    return this.ball.diameter / 2;
  }

  /** Advances one fixed step and returns the physics events it produced. */
  step(): SimEvent[] {
    this.applyRollingResistance();
    this.world.step(this.events);
    this._stepIndex++;

    const out: SimEvent[] = [];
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
    return out;
  }

  dispose(): void {
    this.events.free();
    this.world.free();
  }

  private addStatic(solid: SolidPrimitive): void {
    const mat = PHYSICS_MATERIALS[solid.physics];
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
    desc.setFriction(mat.friction).setRestitution(mat.restitution);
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
    const dv = BALL_ROLLING_RESISTANCE * GRAVITY * this.dt;
    if (speed > 1e-9) {
      const k = Math.max(0, speed - dv) / speed;
      this.ballBody.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      this.ballBody.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
    } else {
      // Pure spin in place: decay it at the same rate expressed at the contact point.
      const spin = Math.hypot(w.x, w.y, w.z) * this.ballRadius;
      if (spin > 1e-9) {
        const k = Math.max(0, spin - dv) / spin;
        this.ballBody.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
      }
    }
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
