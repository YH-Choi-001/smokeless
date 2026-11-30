import {
  buildMarkings,
  type BoxFace,
  type BoxPrimitive,
  type ConvexPrimitive,
  type FieldGeometry,
} from '@rcj/field-specs';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { RobotField, robotOffset } from '@rcj/protocol';
import { useReplay } from '../replay/player';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import { createCarpetTexture } from './carpetTexture';
import { SURFACE_COLORS } from './colors';

/** three.js BoxGeometry material-group order. */
const BOX_FACES: BoxFace[] = ['+x', '-x', '+y', '-y', '+z', '-z'];

export function FieldMeshes({ field }: { field: FieldGeometry }) {
  return (
    <group>
      <Carpet field={field} />
      {field.solids.map((s) => {
        if (s.id === 'floor') return null; // drawn as the textured carpet plane
        return s.kind === 'box' ? (
          <BoxMesh key={s.id} box={s} />
        ) : (
          <ConvexMesh key={s.id} solid={s} />
        );
      })}
    </group>
  );
}

function Carpet({ field }: { field: FieldGeometry }) {
  const gl = useThree((s) => s.gl);
  const texture = useMemo(
    () =>
      createCarpetTexture(
        buildMarkings(field.spec),
        field.innerLength,
        field.innerWidth,
        gl.capabilities.getMaxAnisotropy(),
      ),
    [field, gl],
  );
  useEffect(() => () => texture.dispose(), [texture]);

  // Dev-mode convenience: double-click the floor to put the ball there;
  // Shift + double-click moves the selected robot there, keeping its heading.
  const onDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // A replay is only watched.
    if (useReplay.getState().active) return;
    // In a match, only the human referee moves things (human mode, R6).
    const app = useAppStore.getState();
    if (app.mode === 'competition') {
      if (app.refereeMode !== 'human' || !app.match || app.match.phase === 'setup') return;
      if (e.nativeEvent.shiftKey) {
        const slot = app.selectedSlot;
        const snap = simClient.latest;
        if (!snap || snap[robotOffset(slot) + RobotField.present] !== 1) return;
        const yaw = snap[robotOffset(slot) + RobotField.yaw]!;
        app.refereeCall({ kind: 'placeRobot', slot, pose: { x: e.point.x, z: e.point.z, yaw } });
      } else {
        app.refereeCall({ kind: 'placeBall', x: e.point.x, z: e.point.z });
      }
      return;
    }
    if (e.nativeEvent.shiftKey) {
      const slot = useAppStore.getState().selectedSlot;
      const snap = simClient.latest;
      if (!snap || snap[robotOffset(slot) + RobotField.present] !== 1) return;
      const yaw = snap[robotOffset(slot) + RobotField.yaw]!;
      simClient.send({ type: 'placeRobot', slot, pose: { x: e.point.x, z: e.point.z, yaw } });
      return;
    }
    simClient.send({ type: 'placeBall', x: e.point.x, z: e.point.z });
  };

  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow onDoubleClick={onDoubleClick}>
      <planeGeometry args={[field.innerLength, field.innerWidth]} />
      <meshStandardMaterial map={texture} roughness={0.95} />
    </mesh>
  );
}

function BoxMesh({ box }: { box: BoxPrimitive }) {
  const { center: c, halfExtents: h } = box;
  return (
    <mesh position={[c.x, c.y, c.z]} castShadow receiveShadow>
      <boxGeometry args={[2 * h.x, 2 * h.y, 2 * h.z]} />
      {BOX_FACES.map((face, i) => (
        <meshStandardMaterial
          key={face}
          attach={`material-${i}`}
          color={SURFACE_COLORS[box.faceSurfaces?.[face] ?? box.surface]}
          roughness={0.85}
        />
      ))}
    </mesh>
  );
}

function ConvexMesh({ solid }: { solid: ConvexPrimitive }) {
  const geometry = useMemo(() => {
    const positions = solid.triangles.flatMap((tri) =>
      tri.flatMap((i) => {
        const v = solid.vertices[i]!;
        return [v.x, v.y, v.z];
      }),
    );
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return g;
  }, [solid]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color={SURFACE_COLORS[solid.surface]} roughness={0.95} />
    </mesh>
  );
}
