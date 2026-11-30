import {
  buildRobotGeometry,
  getBallSpec,
  type RobotGeometry,
  type RobotPiece,
} from '@rcj/field-specs';
import { ROBOT_SLOTS, RobotField, robotOffset, type BallType, type RuleSet } from '@rcj/protocol';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  SRGBColorSpace,
  type Group,
  type Mesh,
} from 'three';
import { useReplay } from '../replay/player';
import { frames } from '../sim/frames';
import { useAppStore } from '../state/store';
import { TEAM_COLORS } from '../ui/matchFormat';
import { SensorOverlay } from './SensorOverlay';

// Rules forbid orange/yellow/blue robots (2026 rules §3.1.1); neutral greys only.
const CHASSIS = '#565b63';
const DRUM = '#2a2a2a';
const PLUNGER = '#c3c7cc';

/** Renders every robot slot from the latest snapshot; geometry matches the physics colliders. */
export function Robots({ ball, ruleSet }: { ball: BallType; ruleSet: RuleSet }) {
  const geometry = useMemo(() => buildRobotGeometry(getBallSpec(ball), ruleSet), [ball, ruleSet]);
  return (
    <>
      {Array.from({ length: ROBOT_SLOTS }, (_, slot) => (
        <RobotMesh key={slot} slot={slot} geometry={geometry} />
      ))}
    </>
  );
}

function RobotMesh({ slot, geometry }: { slot: number; geometry: RobotGeometry }) {
  const replaying = useReplay((s) => s.active);
  // Sensor data is not recorded in replays.
  const showSensors = useAppStore((s) => s.showSensors && s.selectedSlot === slot) && !replaying;
  const liveTeam = useAppStore((s) =>
    s.mode === 'competition' ? s.matchConfig.teams[slot] : null,
  );
  const replayTeam = useReplay((s) => s.header?.matchConfig?.teams[slot] ?? null);
  const team = replaying ? replayTeam : liveTeam;
  const group = useRef<Group>(null);
  const plunger = useRef<Mesh>(null);
  const drum = useRef<Mesh>(null);
  const ring = useRef<Mesh>(null);
  const markerTexture = useMemo(() => numberTexture(slot + 1), [slot]);
  useEffect(() => () => markerTexture.dispose(), [markerTexture]);

  const { kicker, drum: d, topMarker: m } = geometry;
  const plungerLength = 0.02;

  useFrame((_, delta) => {
    const g = group.current;
    const snap = frames().latest;
    if (!g || !snap) return;
    const base = robotOffset(slot);
    const present = snap[base + RobotField.present] === 1;
    g.visible = present;
    if (!present) return;
    g.position.set(
      snap[base + RobotField.x]!,
      snap[base + RobotField.y]!,
      snap[base + RobotField.z]!,
    );
    g.rotation.set(0, snap[base + RobotField.yaw]!, 0);
    if (plunger.current) {
      const ext = snap[base + RobotField.kicker]! * kicker.stroke;
      plunger.current.position.x = kicker.restX - plungerLength / 2 + ext;
    }
    if (drum.current) drum.current.rotation.y -= snap[base + RobotField.dribbler]! * 40 * delta;
    if (ring.current) ring.current.visible = useAppStore.getState().selectedSlot === slot;
  });

  return (
    <group ref={group} visible={false}>
      {geometry.pieces.map((p) => (
        <PieceMesh key={p.id} piece={p} />
      ))}
      {/* Dribbler drum (axis along robot-local Z). */}
      <group position={[d.center.x, d.center.y, d.center.z]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh ref={drum} castShadow>
          <cylinderGeometry args={[d.radius, d.radius, 2 * d.halfLength, 16]} />
          <meshStandardMaterial color={DRUM} roughness={0.9} />
        </mesh>
      </group>
      {/* Kicker plunger face at the equator height of the held ball. */}
      <mesh
        ref={plunger}
        position={[kicker.restX - plungerLength / 2, geometry.heldBallCenter.y, 0]}
      >
        <boxGeometry args={[plungerLength, 0.012, kicker.halfWidth * 1.2]} />
        <meshStandardMaterial color={PLUNGER} metalness={0.6} roughness={0.35} />
      </mesh>
      {/* Top marker: white disc with the robot number (2026 rules §3.5). */}
      <mesh
        position={[m.center.x, m.center.y + 0.001, m.center.z]}
        rotation={[-Math.PI / 2, 0, -Math.PI / 2]}
      >
        <circleGeometry args={[m.radius, 32]} />
        <meshStandardMaterial map={markerTexture} roughness={0.6} />
      </mesh>
      {/* Heading arrow on the top plate, pointing to the robot's front (kicker side). */}
      <HeadingArrow radius={geometry.radius} height={geometry.height} />
      {showSensors ? <SensorOverlay slot={slot} /> : null}
      {/* Team ring (competition mode), on top so it shows in 2D. */}
      {team ? (
        <mesh position={[0, geometry.height + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[geometry.radius - 0.018, geometry.radius - 0.004, 48]} />
          <meshBasicMaterial color={TEAM_COLORS[team]} />
        </mesh>
      ) : null}
      {/* Selection ring for the keyboard-driven robot. */}
      <mesh ref={ring} position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[geometry.radius + 0.008, geometry.radius + 0.018, 48]} />
        <meshBasicMaterial color="#34d399" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

function HeadingArrow({ radius, height }: { radius: number; height: number }) {
  const geometry = useMemo(() => {
    const tip = radius * 0.85;
    const back = radius * 0.5;
    const half = radius * 0.22;
    const y = height + 0.0015;
    const g = new BufferGeometry();
    // Wound so the face points up (+Y).
    g.setAttribute(
      'position',
      new Float32BufferAttribute([tip, y, 0, back, y, -half, back, y, half], 3),
    );
    g.computeVertexNormals();
    return g;
  }, [radius, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color="#e5e7eb" />
    </mesh>
  );
}

function PieceMesh({ piece }: { piece: RobotPiece }) {
  const geometry = useMemo(() => {
    const positions = piece.triangles.flatMap((tri) =>
      tri.flatMap((i) => {
        const v = piece.vertices[i]!;
        return [v.x, v.y, v.z];
      }),
    );
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return g;
  }, [piece]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color={CHASSIS} roughness={0.7} metalness={0.1} />
    </mesh>
  );
}

function numberTexture(n: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 84px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), 64, 70);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}
