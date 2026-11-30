import type { FieldSpec, MarkingColor } from './types';

/**
 * 2D marking map of the floor (CLAUDE.md §2, principle 3): drives the rendered carpet
 * texture and, from phase 4, the grayscale sensors. Primitives are painted in order;
 * later ones cover earlier ones. Anything uncovered is carpet.
 *
 * Coordinates are world X/Z in metres. Annulus angles are atan2(z − cz, x − cx).
 */
export type MarkingPrimitive =
  | { kind: 'rect'; x0: number; x1: number; z0: number; z1: number; color: MarkingColor }
  | {
      kind: 'annulus';
      cx: number;
      cz: number;
      rInner: number;
      rOuter: number;
      /** Start angle (rad). */
      a0: number;
      /** End angle (rad), a0 < a1 ≤ a0 + 2π. */
      a1: number;
      color: MarkingColor;
    }
  | { kind: 'disc'; cx: number; cz: number; r: number; color: MarkingColor };

export interface Point2 {
  x: number;
  z: number;
}

export function buildMarkings(spec: FieldSpec): MarkingPrimitive[] {
  const out: MarkingPrimitive[] = [];
  for (const s of [1, -1] as const) out.push(...penaltyArea(spec, s));

  // Centre circle: diameter taken to the line centre.
  const r = spec.centerCircle.diameter / 2;
  const hw = spec.centerCircle.lineWidth / 2;
  out.push({
    kind: 'annulus',
    cx: 0,
    cz: 0,
    rInner: r - hw,
    rOuter: r + hw,
    a0: 0,
    a1: 2 * Math.PI,
    color: 'black',
  });

  for (const p of neutralSpots(spec)) {
    out.push({ kind: 'disc', cx: p.x, cz: p.z, r: spec.neutralSpot.diameter / 2, color: 'black' });
  }

  // Boundary line last: it is part of the playing field, its outer edge at the field limit.
  const gl = spec.playLength / 2;
  const sw = spec.playWidth / 2;
  const lw = spec.lineWidth;
  out.push(
    { kind: 'rect', x0: -gl, x1: gl, z0: sw - lw, z1: sw, color: 'white' },
    { kind: 'rect', x0: -gl, x1: gl, z0: -sw, z1: -sw + lw, color: 'white' },
    { kind: 'rect', x0: gl - lw, x1: gl, z0: -sw, z1: sw, color: 'white' },
    { kind: 'rect', x0: -gl, x1: -gl + lw, z0: -sw, z1: sw, color: 'white' },
  );
  return out;
}

/** Centre spot first, then the four corner spots. */
export function neutralSpots(spec: FieldSpec): Point2[] {
  const x = spec.playLength / 2 - spec.neutralSpot.distanceFromShortEdge;
  const z = spec.neutralSpot.lateralOffset;
  return [
    { x: 0, z: 0 },
    { x, z },
    { x, z: -z },
    { x: -x, z },
    { x: -x, z: -z },
  ];
}

/** Marking colour at a floor point (last primitive containing it wins). */
export function markingAt(
  markings: readonly MarkingPrimitive[],
  x: number,
  z: number,
): MarkingColor {
  for (let i = markings.length - 1; i >= 0; i--) {
    const m = markings[i]!;
    if (contains(m, x, z)) return m.color;
  }
  return 'carpet';
}

function contains(m: MarkingPrimitive, x: number, z: number): boolean {
  switch (m.kind) {
    case 'rect':
      return x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1;
    case 'disc': {
      const dx = x - m.cx;
      const dz = z - m.cz;
      return dx * dx + dz * dz <= m.r * m.r;
    }
    case 'annulus': {
      const dx = x - m.cx;
      const dz = z - m.cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < m.rInner * m.rInner || d2 > m.rOuter * m.rOuter) return false;
      return angleInRange(Math.atan2(dz, dx), m.a0, m.a1);
    }
  }
}

function angleInRange(a: number, a0: number, a1: number): boolean {
  const twoPi = 2 * Math.PI;
  const d = (((a - a0) % twoPi) + twoPi) % twoPi;
  return d <= a1 - a0 + 1e-12;
}

/** Penalty-area outline at the +X (s = 1) or −X (s = −1) end; the line is part of the area. */
function penaltyArea(spec: FieldSpec, s: 1 | -1): MarkingPrimitive[] {
  const { depth, width, cornerRadius: r, lineColor: color } = spec.penaltyArea;
  const lw = spec.lineWidth;
  const gl = spec.playLength / 2;
  const w2 = width / 2;
  const front = gl - depth; // local x' (positive toward this goal)

  const rect = (xa: number, xb: number, z0: number, z1: number): MarkingPrimitive => {
    const [x0, x1] = s > 0 ? [xa, xb] : [-xb, -xa];
    return { kind: 'rect', x0, x1, z0, z1, color };
  };
  const out: MarkingPrimitive[] = [
    rect(front, front + lw, -(w2 - r), w2 - r), // front line
    rect(front + r, gl, w2 - lw, w2), // side line +z
    rect(front + r, gl, -w2, -w2 + lw), // side line −z
  ];
  if (r > 0) {
    const cx = s * (front + r);
    // Local arcs (toward −x', i.e. the field centre, and outward in z), mirrored for s = −1.
    const arcs: [number, number, number][] = [
      [w2 - r, Math.PI / 2, Math.PI],
      [-(w2 - r), -Math.PI, -Math.PI / 2],
    ];
    for (const [cz, a0, a1] of arcs) {
      const [m0, m1] = s > 0 ? [a0, a1] : [Math.PI - a1, Math.PI - a0];
      out.push({ kind: 'annulus', cx, cz, rInner: r - lw, rOuter: r, a0: m0, a1: m1, color });
    }
  }
  return out;
}
