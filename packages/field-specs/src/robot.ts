import type { RuleSet } from '@rcj/protocol';
import type { BallSpec } from './balls';
import { circlePolygon, clipHalfPlane, extrudeConvex, type ConvexMesh, type P2 } from './polygon';
import { getRobotLimits } from './rules';
import type { Vec3 } from './types';

/**
 * Fixed robot hardware profile (docs/robot-api.md §1). Owner-specified unless marked.
 *
 * Robot-local frame: +X = front (kicker side), +Z = right, +Y = up, origin on the floor
 * under the robot centre. Student angles: degrees clockwise from the front.
 */
export const ROBOT_PROFILE = {
  diameter: 0.21,
  height: 0.17, // excluding handle
  mass: 1.05,
  // ASSUMPTION(A19): centre of mass 5 cm above the floor (battery and motors low).
  centerOfMassHeight: 0.05,
  wheel: {
    diameter: 0.05,
    /** Mounting angles, degrees clockwise from front, in motor-index order LF, RF, RB, LB. */
    mountAnglesDeg: [315, 45, 135, 225] as const,
    // ASSUMPTION(A20): wheel contact points 7.5 cm from the robot centre.
    contactRadius: 0.075,
  },
  motor: {
    model: 'Chihai CHR-GM25-370 12V 1:20',
    noLoadRpm: 980, // docs/hardware/chr-gm25-370: 12 V, 1:20 no-load speed
    torqueCapNm: 0.8, // docs/hardware/chr-gm25-370: gearbox max allowable load 8.0 kg·cm
  },
  drive: {
    // ASSUMPTION(A20): rubber omni-wheel rollers on carpet.
    tractionMu: 1.0,
    // ASSUMPTION(A20): residual friction along the free-roller axis.
    rollerAxisMu: 0.05,
    // ASSUMPTION(A8/A20): ideal linear motor modelled as a stiff velocity servo.
    servoTimeConstant: 0.02,
  },
  kicker: {
    // ASSUMPTION(A21): solenoid plunger stroke and recharge time.
    stroke: 0.015,
    rechargeTime: 0.5,
    // ASSUMPTION(A6/A21): impulse delivered to the ball (N·s); the launch speed then depends on
    // the ball's mass. Owner TBC. 0.375 N·s → 3.75 m/s (large ball), 6.5 m/s (golf ball): middle
    // of the 0.30–0.45 N·s window in which both balls reach the far goal yet pass the 2026
    // kicker test (with the A11 rolling resistance).
    impulse: 0.375,
  },
  dribbler: {
    // ASSUMPTION(A22): Ø16 mm rubber drum, 3 m/s max surface speed, μ = 0.5, and a 2 N
    // compression preload (drum mounted slightly into the ball's path) that gives it grip
    // even when nothing else presses the ball against it.
    // μ must stay < 1: with the drum touching the ball 45° above its centre, μ ≥ 1 lets the
    // drum's friction cancel its own normal push and pull the ball in without limit.
    drumRadius: 0.008,
    maxSurfaceSpeed: 3.0,
    mu: 0.5,
    preloadN: 2.0,
  },
  grayscale: { count: 32, circleDiameter: 0.16 },
  irRing: { count: 12, circleDiameter: 0.12 },
  ultrasonic: { count: 4, offsetFromCenter: 0.07, maxRangeCm: 400 },
} as const;

/** Max wheel rim speed at |spd| = 255 under the ideal linear motor model (A8). */
export function wheelMaxSpeed(): number {
  return (ROBOT_PROFILE.motor.noLoadRpm * Math.PI * ROBOT_PROFILE.wheel.diameter) / 60;
}

export interface RobotPiece extends ConvexMesh {
  id: string;
  /** `skid`: frictionless floor contact layer; `body`: bumper/chassis. */
  role: 'skid' | 'body';
}

export interface RobotGeometry {
  radius: number;
  height: number;
  pieces: RobotPiece[];
  notch: {
    width: number;
    /** x of the straight edge across the horn tips (front of the convex hull at the notch). */
    hullEdgeX: number;
    /** x of the notch back plate (= deepest allowed ball position). */
    backX: number;
    captureDepth: number;
  };
  /** Ball centre when held at the maximum allowed capture depth. */
  heldBallCenter: Vec3;
  drum: { center: Vec3; radius: number; halfLength: number };
  kicker: { restX: number; stroke: number; halfWidth: number };
  wheels: { position: Vec3; tangent: Vec3 }[];
  topMarker: { center: Vec3; radius: number };
}

const SEGMENTS = 48;
const SKID_HEIGHT = 0.004; // ASSUMPTION(A19)
const NOTCH_CLEARANCE = 0.004; // ASSUMPTION(A18): per side, between ball and horns

/**
 * Builds the robot shape around the selected ball and rule set (ASSUMPTION A18):
 * the front notch lets the ball enter the convex hull by exactly the rule set's
 * capture-zone depth, and the dribbler drum then touches the ball 45° above its centre
 * (owner spec, A9).
 */
export function buildRobotGeometry(ball: BallSpec, ruleSet: RuleSet): RobotGeometry {
  const R = ROBOT_PROFILE.diameter / 2;
  const H = ROBOT_PROFILE.height;
  const r = ball.diameter / 2;
  const captureDepth = getRobotLimits(ruleSet).captureZoneDepth;

  const width = ball.diameter + 2 * NOTCH_CLEARANCE;
  const hullEdgeX = Math.sqrt(R * R - (width / 2) ** 2);
  const ballRearX = hullEdgeX - captureDepth;
  // ASSUMPTION(A18): the notch back plate (and kicker face) sits exactly at the capture-zone
  // limit, so a ball pulled in by the dribbler stops there: touching the plate at its equator
  // and the drum 45° above its centre.
  const backX = ballRearX;
  const heldBallCenter = { x: ballRearX + r, y: r, z: 0 };

  const { drumRadius } = ROBOT_PROFILE.dribbler;
  const c45 = Math.SQRT1_2;
  const drumCenter = {
    x: heldBallCenter.x - (r + drumRadius) * c45,
    y: heldBallCenter.y + (r + drumRadius) * c45,
    z: 0,
  };
  const roofBottom = drumCenter.y + drumRadius + 0.003;

  const circle = circlePolygon(R, SEGMENTS);
  const main = clipHalfPlane(circle, 1, 0, backX); // x ≤ backX
  const hornRight = clipHalfPlane(clipHalfPlane(circle, -1, 0, -backX), 0, -1, -width / 2); // x ≥ backX, z ≥ w/2
  const hornLeft = clipHalfPlane(clipHalfPlane(circle, -1, 0, -backX), 0, 1, -width / 2); // x ≥ backX, z ≤ −w/2
  const roof: P2[] = [
    { x: backX, z: -width / 2 },
    { x: hullEdgeX, z: -width / 2 },
    { x: hullEdgeX, z: width / 2 },
    { x: backX, z: width / 2 },
  ];

  const pieces: RobotPiece[] = [];
  for (const [id, poly] of [
    ['main', main],
    ['horn-right', hornRight],
    ['horn-left', hornLeft],
  ] as const) {
    pieces.push({ id: `${id}:skid`, role: 'skid', ...extrudeConvex(poly, 0, SKID_HEIGHT) });
    pieces.push({ id: `${id}:body`, role: 'body', ...extrudeConvex(poly, SKID_HEIGHT, H) });
  }
  pieces.push({ id: 'notch-roof:body', role: 'body', ...extrudeConvex(roof, roofBottom, H) });

  const wheels = ROBOT_PROFILE.wheel.mountAnglesDeg.map((deg) => {
    const a = (deg * Math.PI) / 180;
    const rw = ROBOT_PROFILE.wheel.contactRadius;
    // Clockwise tangent: the direction a positive motor command drives this wheel's contact point.
    return {
      position: { x: rw * Math.cos(a), y: 0, z: rw * Math.sin(a) },
      tangent: { x: -Math.sin(a), y: 0, z: Math.cos(a) },
    };
  });

  return {
    radius: R,
    height: H,
    pieces,
    notch: { width, hullEdgeX, backX, captureDepth },
    heldBallCenter,
    drum: { center: drumCenter, radius: drumRadius, halfLength: width / 2 - 0.001 },
    kicker: { restX: ballRearX, stroke: ROBOT_PROFILE.kicker.stroke, halfWidth: width / 2 },
    wheels,
    topMarker: { center: { x: -0.02, y: H, z: 0 }, radius: 0.025 }, // 2026 rules §3.5.1: ≥ Ø 4 cm
  };
}
