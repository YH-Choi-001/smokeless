import { ROBOT_PROFILE } from '@rcj/field-specs';
import { SensorFrame, sensorOffset } from '@rcj/protocol';
import { ULTRASONIC_FACING_DEG, grayscalePosition, SENSOR_PARAMS } from '@rcj/sensors';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BufferGeometry,
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  type InstancedMesh,
} from 'three';
import { simClient } from '../sim/simClient';

const IR_COUNT = 12;
const IR_RADIUS = ROBOT_PROFILE.irRing.circleDiameter / 2;
const UTS_OFFSET = ROBOT_PROFILE.ultrasonic.offsetFromCenter;
const SEGMENTS = IR_COUNT + 1 + 4; // IR spokes, ball bearing, ultrasonic beams
const DEG = Math.PI / 180;

const IR_COLOR = new Color('#ff4d4d');
const BEARING_COLOR = new Color('#ffd400');
const UTS_COLOR = new Color('#38bdf8');
const WHITE = new Color('#ffffff');
const GREEN = new Color('#22c55e');
const BLACK = new Color('#111111');

/**
 * Debug overlay drawn in the robot's local frame (child of its group): IR channel spokes,
 * the reported ball bearing, ultrasonic beams to their echoes and grayscale readings.
 */
export function SensorOverlay({ slot }: { slot: number }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(SEGMENTS * 6), 3));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(SEGMENTS * 6), 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const dots = useRef<InstancedMesh>(null);
  const dotGeometry = useMemo(() => new CircleGeometry(0.006, 12).rotateX(-Math.PI / 2), []);
  const dotMaterial = useMemo(() => new MeshBasicMaterial(), []);

  useEffect(() => {
    const mesh = dots.current;
    if (!mesh) return;
    const m = new Matrix4();
    for (let k = 0; k < 32; k++) {
      const p = grayscalePosition(k);
      mesh.setMatrixAt(k, m.makeTranslation(p.x, 0.0025, p.z));
      mesh.setColorAt(k, GREEN);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(() => {
    const snap = simClient.latest;
    if (!snap) return;
    const base = sensorOffset(slot);
    const pos = geometry.getAttribute('position') as Float32BufferAttribute;
    const col = geometry.getAttribute('color') as Float32BufferAttribute;
    const p = pos.array as Float32Array;
    const c = col.array as Float32Array;
    let i = 0;
    const seg = (
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      color: Color,
    ) => {
      p.set([x1, y1, z1, x2, y2, z2], i * 6);
      c.set([color.r, color.g, color.b, color.r, color.g, color.b], i * 6);
      i++;
    };

    const h = SENSOR_PARAMS.ir.height;
    for (let ch = 0; ch < IR_COUNT; ch++) {
      const a = (2 * Math.PI * ch) / IR_COUNT;
      const v = snap[base + SensorFrame.LENGTH + ch]! / 255;
      const r0 = IR_RADIUS;
      const r1 = IR_RADIUS + 0.02 + v * 0.14;
      seg(r0 * Math.cos(a), h, r0 * Math.sin(a), r1 * Math.cos(a), h, r1 * Math.sin(a), IR_COLOR);
    }
    const bearing = snap[base + SensorFrame.IR_BALL_ANGLE]!;
    if (bearing <= 360) {
      const a = bearing * DEG;
      seg(0, 0.02, 0, 0.3 * Math.cos(a), 0.02, 0.3 * Math.sin(a), BEARING_COLOR);
    } else seg(0, 0, 0, 0, 0, 0, BEARING_COLOR);

    const uh = SENSOR_PARAMS.ultrasonic.height;
    for (let side = 0; side < 4; side++) {
      const f = ULTRASONIC_FACING_DEG[side]! * DEG;
      const cm = snap[base + SensorFrame.UTS + side]!;
      const len = cm >= 888 ? 0 : cm / 100;
      const x0 = UTS_OFFSET * Math.cos(f);
      const z0 = UTS_OFFSET * Math.sin(f);
      seg(x0, uh, z0, x0 + len * Math.cos(f), uh, z0 + len * Math.sin(f), UTS_COLOR);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;

    const mesh = dots.current;
    if (mesh) {
      for (let k = 0; k < 32; k++) {
        const v = snap[base + SensorFrame.ANALOG + k]!;
        mesh.setColorAt(k, v >= 512 ? WHITE : v < 200 ? BLACK : GREEN);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      <lineSegments geometry={geometry} frustumCulled={false}>
        <lineBasicMaterial vertexColors depthTest={false} transparent opacity={0.9} />
      </lineSegments>
      <instancedMesh ref={dots} args={[dotGeometry, dotMaterial, 32]} frustumCulled={false} />
    </group>
  );
}
