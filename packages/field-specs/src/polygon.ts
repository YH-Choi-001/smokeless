import type { Vec3 } from './types';

/** 2D point in a horizontal plane: (x, z). */
export interface P2 {
  x: number;
  z: number;
}

/** Regular polygon approximating a circle (counter-clockwise in x/z). */
export function circlePolygon(radius: number, segments: number): P2[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (2 * Math.PI * i) / segments;
    return { x: radius * Math.cos(a), z: radius * Math.sin(a) };
  });
}

/** Clips a convex polygon by the half-plane a·x + b·z ≤ c (Sutherland–Hodgman). */
export function clipHalfPlane(poly: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  const inside = (p: P2) => a * p.x + b * p.z <= c + 1e-12;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]!;
    const next = poly[(i + 1) % poly.length]!;
    const curIn = inside(cur);
    const nextIn = inside(next);
    if (curIn) out.push(cur);
    if (curIn !== nextIn) {
      const dc = a * cur.x + b * cur.z - c;
      const dn = a * next.x + b * next.z - c;
      const t = dc / (dc - dn);
      out.push({ x: cur.x + t * (next.x - cur.x), z: cur.z + t * (next.z - cur.z) });
    }
  }
  return out;
}

export interface ConvexMesh {
  vertices: Vec3[];
  triangles: [number, number, number][];
}

/** Extrudes a convex polygon between heights y0 < y1 into a convex prism. */
export function extrudeConvex(poly: P2[], y0: number, y1: number): ConvexMesh {
  const n = poly.length;
  const vertices: Vec3[] = [
    ...poly.map((p) => ({ x: p.x, y: y0, z: p.z })),
    ...poly.map((p) => ({ x: p.x, y: y1, z: p.z })),
  ];
  const tris: [number, number, number][] = [];
  for (let i = 1; i < n - 1; i++) {
    tris.push([0, i, i + 1]); // bottom
    tris.push([n, n + i, n + i + 1]); // top
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tris.push([i, j, n + j], [i, n + j, n + i]); // sides
  }
  return { vertices, triangles: tris.map((t) => orientOutward(vertices, t)) };
}

/** Flips a triangle of a convex solid so its normal points away from the solid's centroid. */
export function orientOutward(v: Vec3[], tri: [number, number, number]): [number, number, number] {
  const [a, b, c] = tri.map((i) => v[i]!) as [Vec3, Vec3, Vec3];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of v) {
    cx += p.x / v.length;
    cy += p.y / v.length;
    cz += p.z / v.length;
  }
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const ox = (a.x + b.x + c.x) / 3 - cx;
  const oy = (a.y + b.y + c.y) / 3 - cy;
  const oz = (a.z + b.z + c.z) / 3 - cz;
  return nx * ox + ny * oy + nz * oz >= 0 ? tri : [tri[0], tri[2], tri[1]];
}
