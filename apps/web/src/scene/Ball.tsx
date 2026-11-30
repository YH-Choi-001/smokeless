import { getBallSpec } from '@rcj/field-specs';
import { SnapshotIndex, type BallType } from '@rcj/protocol';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CanvasTexture, Quaternion, SRGBColorSpace, type Mesh } from 'three';
import { frames } from '../sim/frames';

const qPrev = new Quaternion();
const qNext = new Quaternion();

/** Renders the ball from the latest two snapshots, interpolated to hide the 60 Hz cadence. */
export function Ball({ type }: { type: BallType }) {
  const spec = getBallSpec(type);
  const ref = useRef<Mesh>(null);
  const texture = useMemo(() => stripedTexture(spec.color), [spec.color]);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(() => {
    const mesh = ref.current;
    const source = frames();
    const next = source.latest;
    if (!mesh || !next) return;
    const prev = source.previous ?? next;
    const alpha = Math.min(1, (performance.now() - source.latestAt) / source.interval);
    const p = SnapshotIndex.ballPos;
    const q = SnapshotIndex.ballQuat;
    mesh.position.set(
      lerp(prev[p]!, next[p]!, alpha),
      lerp(prev[p + 1]!, next[p + 1]!, alpha),
      lerp(prev[p + 2]!, next[p + 2]!, alpha),
    );
    qPrev.set(prev[q]!, prev[q + 1]!, prev[q + 2]!, prev[q + 3]!);
    qNext.set(next[q]!, next[q + 1]!, next[q + 2]!, next[q + 3]!);
    mesh.quaternion.slerpQuaternions(qPrev, qNext, alpha);
  });

  return (
    <mesh ref={ref} castShadow position={[0, spec.diameter / 2, 0]}>
      <sphereGeometry args={[spec.diameter / 2, 32, 16]} />
      <meshStandardMaterial map={texture} roughness={0.5} />
    </mesh>
  );
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Ball colour with darker bands so rolling is visible. */
function stripedTexture(color: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 64, 32);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let i = 0; i < 4; i++) ctx.fillRect(i * 16, 0, 4, 32);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}
