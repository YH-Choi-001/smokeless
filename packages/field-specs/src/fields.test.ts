import { describe, expect, it } from 'vitest';
import { FIELD_2018, FIELD_2026, getFieldSpec } from './fields';
import { buildFieldGeometry, goalMouthX } from './geometry';
import { buildMarkings, markingAt, neutralSpots } from './markings';
import type { BoxPrimitive, ConvexPrimitive } from './types';
import { BALLS, getBallSpec } from './balls';
import { MAX_ROLLING_RESISTANCE } from './physics-materials';
import { ROBOT_PROFILE, buildRobotGeometry, wheelMaxSpeed } from './robot';
import { getRobotLimits } from './rules';

const editions = [FIELD_2018, FIELD_2026];

describe.each(editions)('field $edition', (spec) => {
  const geo = buildFieldGeometry(spec);

  it('has the total dimensions stated by the rules (182 × 243 cm incl. outer area)', () => {
    // R2018 §4.2 and F2026 §Dimensions both state 182 cm by 243 cm in total.
    expect(geo.innerLength).toBeCloseTo(2.43, 9);
    expect(geo.innerWidth).toBeCloseTo(1.82, 9);
  });

  it('places both goals inside the walls with a 74 mm deep inner space', () => {
    const backs = geo.solids.filter(
      (s): s is BoxPrimitive => s.kind === 'box' && s.tag?.kind === 'goalBack',
    );
    expect(backs.map((b) => b.tag!.kind === 'goalBack' && b.tag!.goal).sort()).toEqual([
      'blue',
      'yellow',
    ]);
    for (const b of backs) {
      const innerFace = Math.abs(b.center.x) - b.halfExtents.x;
      expect(innerFace).toBeCloseTo(goalMouthX(spec) + 0.074, 9);
      expect(Math.abs(b.center.x) + b.halfExtents.x).toBeLessThan(geo.innerLength / 2);
    }
  });

  it('marks the five neutral spots as black dots', () => {
    const marks = buildMarkings(spec);
    const spots = neutralSpots(spec);
    expect(spots).toHaveLength(5);
    for (const p of spots) expect(markingAt(marks, p.x, p.z)).toBe('black');
  });

  it('marks the boundary line white and the outer area as carpet', () => {
    const marks = buildMarkings(spec);
    const gl = spec.playLength / 2;
    const sw = spec.playWidth / 2;
    expect(markingAt(marks, 0, sw - 0.01)).toBe('white');
    expect(markingAt(marks, 0, sw + 0.01)).toBe('carpet');
    expect(markingAt(marks, gl - 0.01, -0.5)).toBe('white');
    expect(markingAt(marks, gl + 0.05, -0.5)).toBe('carpet');
    expect(markingAt(marks, 0.15, 0.1)).toBe('carpet');
    expect(markingAt(marks, 0.3, 0)).toBe('black'); // centre circle
  });
});

describe('edition differences', () => {
  it('2018: black square penalty area 30 × 90 cm', () => {
    const marks = buildMarkings(FIELD_2018);
    const gl = FIELD_2018.playLength / 2;
    expect(markingAt(marks, gl - 0.29, 0)).toBe('black'); // front line
    expect(markingAt(marks, -(gl - 0.29), 0)).toBe('black');
    expect(markingAt(marks, gl - 0.29, 0.44)).toBe('black'); // square corner
    expect(markingAt(marks, gl - 0.15, 0.44)).toBe('black'); // side line
    expect(markingAt(marks, gl - 0.15, 0.2)).toBe('carpet'); // inside the area
  });

  it('2026: white penalty area 25 × 80 cm with 15 cm rounded front corners', () => {
    const marks = buildMarkings(FIELD_2026);
    const gl = FIELD_2026.playLength / 2;
    for (const s of [1, -1]) {
      expect(markingAt(marks, s * (gl - 0.24), 0)).toBe('white'); // front line
      expect(markingAt(marks, s * (gl - 0.05), 0.39)).toBe('white'); // side line
      // The sharp corner is cut off by the rounding...
      expect(markingAt(marks, s * (gl - 0.24), 0.39)).toBe('carpet');
      // ...and the arc runs through the 45° point of the corner circle (centre gl−0.10, 0.25).
      const a = (135 * Math.PI) / 180;
      const x = gl - 0.1 + 0.14 * Math.cos(a);
      const z = 0.25 + 0.14 * Math.sin(a);
      expect(markingAt(marks, s * x, z)).toBe('white');
      expect(markingAt(marks, s * x, -z)).toBe('white');
    }
  });

  it('2026 omits the wedge behind the goals; 2018 does not', () => {
    const shortWallWedges = (edition: '2018' | '2026') =>
      buildFieldGeometry(getFieldSpec(edition)).solids.filter(
        (s): s is ConvexPrimitive =>
          s.kind === 'convex' && s.id.startsWith('wedge') && s.id.includes('x'),
      );
    const coversZ0 = (w: ConvexPrimitive) => {
      const zs = w.vertices.map((v) => v.z);
      return Math.min(...zs) < 0 && Math.max(...zs) > 0;
    };
    expect(shortWallWedges('2018').some(coversZ0)).toBe(true);
    expect(shortWallWedges('2026').some(coversZ0)).toBe(false);
  });

  it('2018 goals have a cross-bar, 2026 goals do not', () => {
    const ids = (e: '2018' | '2026') => buildFieldGeometry(getFieldSpec(e)).solids.map((s) => s.id);
    expect(ids('2018').filter((id) => id.endsWith(':crossbar'))).toHaveLength(2);
    expect(ids('2026').filter((id) => id.endsWith(':crossbar'))).toHaveLength(0);
  });
});

describe('robot profile', () => {
  it('derives 2.57 m/s max wheel speed from 980 rpm and Ø 5 cm wheels', () => {
    expect(wheelMaxSpeed()).toBeCloseTo(2.566, 3);
  });
});

describe('robot geometry', () => {
  const combos = (['2018', '2026'] as const).flatMap((ruleSet) =>
    (['large-ir', 'golf-ir'] as const).map((ball) => ({ ruleSet, ball })),
  );

  it.each(combos)(
    'fits the $ruleSet limits and the capture zone with the $ball ball',
    ({ ruleSet, ball }) => {
      const limits = getRobotLimits(ruleSet);
      const spec = getBallSpec(ball);
      const g = buildRobotGeometry(spec, ruleSet);
      expect(2 * g.radius).toBeLessThanOrEqual(limits.diameter);
      expect(g.height).toBeLessThanOrEqual(limits.height);
      expect(ROBOT_PROFILE.mass).toBeLessThanOrEqual(limits.mass);
      // The held ball penetrates the convex hull by exactly the allowed depth.
      const penetration = g.notch.hullEdgeX - (g.heldBallCenter.x - spec.diameter / 2);
      expect(penetration).toBeCloseTo(limits.captureZoneDepth, 9);
      // The ball fits between the horns.
      expect(g.notch.width).toBeGreaterThan(spec.diameter);
      // Drum touches the held ball 45° above its centre (owner spec).
      const d = g.drum;
      const dx = g.heldBallCenter.x - d.center.x;
      const dy = d.center.y - g.heldBallCenter.y;
      expect(Math.hypot(dx, dy)).toBeCloseTo(spec.diameter / 2 + d.radius, 9);
      expect(Math.atan2(dy, dx)).toBeCloseTo(Math.PI / 4, 9);
      // Every piece stays inside the Ø 21 cm cylinder.
      for (const p of g.pieces) {
        for (const v of p.vertices)
          expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(g.radius + 1e-9);
      }
    },
  );

  it('drives LF/RB along front-right and RF/LB along front-left diagonals (Jason rect_ctrl)', () => {
    const g = buildRobotGeometry(getBallSpec('golf-ir'), '2026');
    const [lf, rf, rb, lb] = g.wheels.map((w) => w.tangent);
    const s = Math.SQRT1_2;
    expect(lf!.x).toBeCloseTo(s); // +front
    expect(lf!.z).toBeCloseTo(s); // +right
    expect(rf!.x).toBeCloseTo(-s);
    expect(rf!.z).toBeCloseTo(s);
    expect(rb!.x).toBeCloseTo(-s);
    expect(rb!.z).toBeCloseTo(-s);
    expect(lb!.x).toBeCloseTo(s);
    expect(lb!.z).toBeCloseTo(-s);
  });
});

describe('balls', () => {
  it.each(Object.values(BALLS))(
    '$label rolls back off the wedge (c_rr below the slope limit)',
    (ball) => {
      expect(ball.rollingResistance).toBeGreaterThan(0);
      expect(ball.rollingResistance).toBeLessThan(MAX_ROLLING_RESISTANCE);
    },
  );
});
