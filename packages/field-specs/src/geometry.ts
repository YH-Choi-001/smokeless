import type { GoalColor } from '@rcj/protocol';
import type {
  BoxFace,
  BoxPrimitive,
  ColliderTag,
  ConvexPrimitive,
  FieldGeometry,
  FieldSpec,
  PhysicsMaterialId,
  SolidPrimitive,
  SurfaceMaterial,
  Vec3,
} from './types';

/**
 * Builds the static solids of a field from its spec. World frame (CLAUDE.md §4): Y-up,
 * floor top at y = 0, origin at the centre spot, long axis along X, goals at ±X.
 *
 * The same primitives feed the Rapier colliders (sim-core) and the meshes (apps/web).
 */
export function buildFieldGeometry(spec: FieldSpec): FieldGeometry {
  const innerLength = spec.playLength + 2 * spec.outerArea;
  const innerWidth = spec.playWidth + 2 * spec.outerArea;
  const hx = innerLength / 2;
  const hz = innerWidth / 2;
  const t = spec.wall.thickness;
  const h = spec.wall.height;

  const solids: SolidPrimitive[] = [];

  // Floor slab, top face at y = 0, extending under the walls.
  solids.push(box('floor', [-hx - t, hx + t], [-0.05, 0], [-hz - t, hz + t], 'carpet', 'carpet'));

  // Walls: the ±X walls span the full outer extent (covering the corners).
  solids.push(box('wall+x', [hx, hx + t], [0, h], [-hz - t, hz + t], 'wall', 'wall'));
  solids.push(box('wall-x', [-hx - t, -hx], [0, h], [-hz - t, hz + t], 'wall', 'wall'));
  solids.push(box('wall+z', [-hx, hx], [0, h], [hz, hz + t], 'wall', 'wall'));
  solids.push(box('wall-z', [-hx, hx], [0, h], [-hz - t, -hz], 'wall', 'wall'));

  // Wedges along the walls so a ball that leaves the playing field rolls back.
  solids.push(wedge('wedge+z', 'x', -hx, hx, hz, -1, spec));
  solids.push(wedge('wedge-z', 'x', -hx, hx, -hz, 1, spec));
  for (const s of [1, -1] as const) {
    const id = s > 0 ? 'wedge+x' : 'wedge-x';
    const inward = s > 0 ? -1 : 1;
    if (spec.wedge.omitBehindGoals) {
      const gap = spec.goal.innerWidth / 2 + spec.goal.panelThickness;
      solids.push(wedge(`${id}:a`, 'z', -hz, -gap, s * hx, inward, spec));
      solids.push(wedge(`${id}:b`, 'z', gap, hz, s * hx, inward, spec));
    } else {
      solids.push(wedge(id, 'z', -hz, hz, s * hx, inward, spec));
    }
  }

  for (const s of [1, -1] as const) {
    solids.push(...goalSolids(spec, s));
  }

  return { spec, innerLength, innerWidth, solids };
}

/** Which goal colour sits at the given end (+1 = +X). */
export function goalColorAt(spec: FieldSpec, side: 1 | -1): GoalColor {
  return side === spec.yellowGoalSide ? 'yellow' : 'blue';
}

/**
 * x-coordinate of the goal mouth plane (|x|).
 * ASSUMPTION(A17): the goal's inner space starts at the inner edge of the boundary line, so the
 * line lies inside the goal (F2026 build guide: "the white line should be inside the goal";
 * R2018 §4.4: posts and cross-bar over the white line).
 */
export function goalMouthX(spec: FieldSpec): number {
  return spec.playLength / 2 - spec.lineWidth;
}

function goalSolids(spec: FieldSpec, s: 1 | -1): SolidPrimitive[] {
  const color = goalColorAt(spec, s);
  const inner: SurfaceMaterial = color === 'yellow' ? 'goal-yellow' : 'goal-blue';
  const {
    innerWidth,
    innerHeight,
    innerDepth,
    panelThickness: pt,
    hasRoof,
    crossBarHeight,
  } = spec.goal;
  const gw = innerWidth / 2;
  const mouth = goalMouthX(spec);
  const back = mouth + innerDepth;
  const top = innerHeight + (hasRoof ? pt : 0);
  const prefix = `goal-${color}`;
  const xr = (a: number, b: number): [number, number] => [s * a, s * b];

  const solids: SolidPrimitive[] = [
    box(
      `${prefix}:back`,
      xr(back, back + pt),
      [0, top],
      [-gw - pt, gw + pt],
      'goal-exterior',
      'goal',
      {
        faceSurfaces: { [s > 0 ? '-x' : '+x']: inner },
        tag: { kind: 'goalBack', goal: color },
      },
    ),
    box(
      `${prefix}:side+z`,
      xr(mouth, back),
      [0, innerHeight],
      [gw, gw + pt],
      'goal-exterior',
      'goal',
      {
        faceSurfaces: { '-z': inner },
      },
    ),
    box(
      `${prefix}:side-z`,
      xr(mouth, back),
      [0, innerHeight],
      [-gw - pt, -gw],
      'goal-exterior',
      'goal',
      {
        faceSurfaces: { '+z': inner },
      },
    ),
  ];
  if (hasRoof) {
    solids.push(
      box(
        `${prefix}:roof`,
        xr(mouth, back),
        [innerHeight, innerHeight + pt],
        [-gw - pt, gw + pt],
        'goal-exterior',
        'goal',
        {
          faceSurfaces: { '-y': inner },
        },
      ),
    );
  }
  if (crossBarHeight !== null) {
    // R2018 §4.4: cross-bar exactly over the white line, painted in the goal colour.
    solids.push(
      box(
        `${prefix}:crossbar`,
        xr(mouth, mouth + spec.lineWidth),
        [innerHeight - crossBarHeight, innerHeight],
        [-gw, gw],
        inner,
        'goal',
      ),
    );
  }
  return solids;
}

function box(
  id: string,
  xRange: [number, number],
  yRange: [number, number],
  zRange: [number, number],
  surface: SurfaceMaterial,
  physics: PhysicsMaterialId,
  extra: { faceSurfaces?: Partial<Record<BoxFace, SurfaceMaterial>>; tag?: ColliderTag } = {},
): BoxPrimitive {
  const [x0, x1] = sorted(xRange);
  const [y0, y1] = sorted(yRange);
  const [z0, z1] = sorted(zRange);
  return {
    kind: 'box',
    id,
    surface,
    physics,
    center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 },
    halfExtents: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: (z1 - z0) / 2 },
    ...extra,
  };
}

/**
 * Triangular prism lying against a wall: full `rise` at the wall, 0 at `base` inward.
 * `along` is the axis the wedge runs along; `wall` the wall-face coordinate on the other
 * horizontal axis; `inward` the direction (±1) from the wall into the field.
 */
function wedge(
  id: string,
  along: 'x' | 'z',
  from: number,
  to: number,
  wall: number,
  inward: 1 | -1,
  spec: FieldSpec,
): ConvexPrimitive {
  const { base, rise } = spec.wedge;
  const toe = wall + inward * base;
  const p = (u: number, y: number, w: number): Vec3 =>
    along === 'x' ? { x: u, y, z: w } : { x: w, y, z: u };
  const vertices = [
    p(from, 0, wall), // 0
    p(to, 0, wall), // 1
    p(from, rise, wall), // 2
    p(to, rise, wall), // 3
    p(from, 0, toe), // 4
    p(to, 0, toe), // 5
  ];
  const faces: [number, number, number][] = [
    [2, 3, 5],
    [2, 5, 4], // slope
    [0, 1, 3],
    [0, 3, 2], // wall side
    [0, 1, 5],
    [0, 5, 4], // bottom
    [0, 2, 4], // end
    [1, 3, 5], // end
  ];
  return {
    kind: 'convex',
    id,
    surface: 'carpet',
    physics: 'carpet',
    vertices,
    triangles: faces.map((f) => orientOutward(vertices, f)),
  };
}

function orientOutward(v: Vec3[], tri: [number, number, number]): [number, number, number] {
  const [a, b, c] = tri.map((i) => v[i]!) as [Vec3, Vec3, Vec3];
  const centroid = v.reduce(
    (acc, p) => ({
      x: acc.x + p.x / v.length,
      y: acc.y + p.y / v.length,
      z: acc.z + p.z / v.length,
    }),
    { x: 0, y: 0, z: 0 },
  );
  const ab = sub(b, a);
  const ac = sub(c, a);
  const n = {
    x: ab.y * ac.z - ab.z * ac.y,
    y: ab.z * ac.x - ab.x * ac.z,
    z: ab.x * ac.y - ab.y * ac.x,
  };
  const faceCenter = {
    x: (a.x + b.x + c.x) / 3,
    y: (a.y + b.y + c.y) / 3,
    z: (a.z + b.z + c.z) / 3,
  };
  const out = sub(faceCenter, centroid);
  const dot = n.x * out.x + n.y * out.y + n.z * out.z;
  return dot >= 0 ? tri : [tri[0], tri[2], tri[1]];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function sorted([a, b]: [number, number]): [number, number] {
  return a <= b ? [a, b] : [b, a];
}
