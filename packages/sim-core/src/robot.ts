import RAPIER, {
  type Collider,
  type RigidBody,
  type World,
} from '@dimforge/rapier3d-deterministic-compat';
import {
  GRAVITY,
  PHYSICS_MATERIALS,
  ROBOT_PROFILE,
  wheelMaxSpeed,
  type PhysicsMaterialId,
  type RobotGeometry,
} from '@rcj/field-specs';
import { IDLE_COMMAND, type RobotCommand, type RobotPose } from '@rcj/protocol';

export interface Vec2 {
  x: number;
  z: number;
}

/** Quaternion for a rotation of `yaw` rad about +Y. */
export function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** Sim yaw (rad, CCW+ about +Y) of a body whose X/Z rotations are locked. */
export function yawOf(q: { y: number; w: number }): number {
  return 2 * Math.atan2(q.y, q.w);
}

/** Robot-local (x = front, z = right) → world horizontal vector, for a robot at `yaw`. */
export function localToWorld(yaw: number, lx: number, lz: number): Vec2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * lx + s * lz, z: -s * lx + c * lz };
}

/** World horizontal vector → robot-local (x = front, z = right). */
export function worldToLocal(yaw: number, wx: number, wz: number): Vec2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * wx - s * wz, z: s * wx + c * wz };
}

export function applyMaterial(
  desc: RAPIER.ColliderDesc,
  id: PhysicsMaterialId,
): RAPIER.ColliderDesc {
  const m = PHYSICS_MATERIALS[id];
  desc.setFriction(m.friction).setRestitution(m.restitution);
  if (m.frictionCombine === 'min') desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
  if (m.restitutionCombine === 'min') {
    desc.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
  }
  return desc;
}

/**
 * One robot's rigid body and drive model (CLAUDE.md §4, "Physics fidelity").
 *
 * The chassis is a dynamic body with tilt locked. It rests on a frictionless skid layer;
 * each omni-wheel is modelled as a force at its contact point: an ideal linear velocity servo
 * along the drive direction (target rim speed ∝ motor command, A8), capped by the gearbox
 * torque limit and by traction, plus weak friction along the free-roller axis.
 */
export class SimRobot {
  readonly slot: number;
  readonly body: RigidBody;
  readonly drum: Collider;
  readonly geometry: RobotGeometry;
  command: RobotCommand = IDLE_COMMAND;
  /** Previous kicker command, for rising-edge detection. */
  prevKicker = false;
  lastKickTime = -Infinity;

  private readonly wheelMass = ROBOT_PROFILE.mass / 4;
  private readonly wheelForceCap: number;
  private readonly rollerForceCap: number;
  private readonly vMax = wheelMaxSpeed();

  constructor(world: World, geometry: RobotGeometry, slot: number, pose: RobotPose) {
    this.slot = slot;
    this.geometry = geometry;
    const m = ROBOT_PROFILE.mass;
    const R = geometry.radius;
    const H = geometry.height;
    const normal = (m * GRAVITY) / 4;
    this.wheelForceCap = Math.min(
      ROBOT_PROFILE.motor.torqueCapNm / (ROBOT_PROFILE.wheel.diameter / 2),
      ROBOT_PROFILE.drive.tractionMu * normal,
    );
    this.rollerForceCap = ROBOT_PROFILE.drive.rollerAxisMu * normal;

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pose.x, 0.0005, pose.z)
        .setRotation(yawQuat(pose.yaw))
        .enabledRotations(false, true, false)
        // ASSUMPTION(A19): uniform-cylinder inertia about the centre of mass.
        .setAdditionalMassProperties(
          m,
          { x: 0, y: ROBOT_PROFILE.centerOfMassHeight, z: 0 },
          {
            x: (m * (3 * R * R + H * H)) / 12,
            y: (m * R * R) / 2,
            z: (m * (3 * R * R + H * H)) / 12,
          },
          { x: 0, y: 0, z: 0, w: 1 },
        )
        .setCanSleep(false),
    );

    for (const piece of geometry.pieces) {
      const desc = RAPIER.ColliderDesc.convexHull(
        new Float32Array(piece.vertices.flatMap((v) => [v.x, v.y, v.z])),
      );
      if (!desc) throw new Error(`Could not build robot collider ${piece.id}`);
      world.createCollider(
        applyMaterial(desc.setDensity(0), piece.role === 'skid' ? 'skid' : 'robot'),
        this.body,
      );
    }

    const d = geometry.drum;
    // ASSUMPTION(A22): the dribbler is compliantly mounted, so it does not take rigid impacts:
    // a bumped ball rebounds off the back plate. The drum is a sensor; sim-core applies its grip.
    this.drum = world.createCollider(
      applyMaterial(
        RAPIER.ColliderDesc.cylinder(d.halfLength, d.radius)
          .setSensor(true)
          .setDensity(0)
          // Rapier cylinders run along local Y; rotate the axis onto robot-local Z.
          .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })
          .setTranslation(d.center.x, d.center.y, d.center.z),
        'drum',
      ),
      this.body,
    );
  }

  get yaw(): number {
    return yawOf(this.body.rotation());
  }

  pose(): RobotPose & { y: number } {
    const p = this.body.translation();
    return { x: p.x, y: p.y, z: p.z, yaw: this.yaw };
  }

  setPose(pose: RobotPose): void {
    this.body.setTranslation({ x: pose.x, y: 0.0005, z: pose.z }, true);
    this.body.setRotation(yawQuat(pose.yaw), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** World velocity of a body-fixed point at world (px, pz). */
  pointVelocity(px: number, pz: number): Vec2 {
    const p = this.body.translation();
    const v = this.body.linvel();
    const w = this.body.angvel().y;
    // ω × r with ω = (0, w, 0): (w·rz, ·, −w·rx)
    return { x: v.x + w * (pz - p.z), z: v.z - w * (px - p.x) };
  }

  /** Applies one step of wheel forces as impulses. */
  applyDrive(dt: number): void {
    const p = this.body.translation();
    const yaw = this.yaw;
    const tau = ROBOT_PROFILE.drive.servoTimeConstant;
    this.geometry.wheels.forEach((wheel, i) => {
      const off = localToWorld(yaw, wheel.position.x, wheel.position.z);
      const t = localToWorld(yaw, wheel.tangent.x, wheel.tangent.z);
      const n = { x: -t.z, z: t.x }; // free-roller axis, perpendicular to the drive direction
      const px = p.x + off.x;
      const pz = p.z + off.z;
      const vp = this.pointVelocity(px, pz);
      const vt = vp.x * t.x + vp.z * t.z;
      const vn = vp.x * n.x + vp.z * n.z;
      const target = ((this.command.motors[i] ?? 0) / 255) * this.vMax;
      const ft = clamp((this.wheelMass * (target - vt)) / tau, this.wheelForceCap);
      const fn = clamp((-this.wheelMass * vn) / tau, this.rollerForceCap);
      this.body.applyImpulseAtPoint(
        { x: (ft * t.x + fn * n.x) * dt, y: 0, z: (ft * t.z + fn * n.z) * dt },
        { x: px, y: p.y + ROBOT_PROFILE.centerOfMassHeight, z: pz },
        true,
      );
    });
  }

  dispose(world: World): void {
    world.removeRigidBody(this.body);
  }
}

function clamp(v: number, cap: number): number {
  return Math.max(-cap, Math.min(cap, v));
}
