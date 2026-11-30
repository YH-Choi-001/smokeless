import { getFieldSpec, type FieldSpec } from '@rcj/field-specs';
import { defaultMatchConfig, type MatchConfig, type Team } from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { kickoffPlacements } from './kickoff';
import { initialMatchState, reduceMatch } from './match';

const formats: { label: string; teams: MatchConfig['teams'] }[] = [
  { label: '1v0', teams: ['home', null, null, null] },
  { label: '2v0', teams: ['home', 'home', null, null] },
  { label: '1v1', teams: ['home', null, 'away', null] },
  { label: '2v1', teams: ['home', 'home', 'away', null] },
  { label: '2v2', teams: ['home', 'home', 'away', 'away'] },
];

const cases = (['2018', '2026'] as const).flatMap((edition) =>
  formats.flatMap((f) => (['home', 'away'] as Team[]).map((kick) => ({ edition, kick, ...f }))),
);

/** A robot is fully inside a penalty area if its whole disc is within the area rectangle. */
function fullyInsidePenalty(spec: FieldSpec, x: number, z: number, r: number): boolean {
  const gl = spec.playLength / 2;
  const { depth, width } = spec.penaltyArea;
  return Math.abs(x) + r <= gl && Math.abs(x) - r >= gl - depth && Math.abs(z) + r <= width / 2;
}

describe.each(cases)(
  'kick-off placement $edition $label, $kick kicks off',
  ({ edition, kick, teams }) => {
    const spec = getFieldSpec(edition);
    const config: MatchConfig = { ...defaultMatchConfig(), teams, kickoffFirst: kick };
    const state = reduceMatch(initialMatchState(config), { type: 'start' }, edition).state;
    const placements = kickoffPlacements(spec, state);
    const R = 0.105;

    it('places exactly the team robots', () => {
      expect(placements.map((p) => p.slot).sort()).toEqual(
        teams.flatMap((t, i) => (t ? [i] : [])).sort(),
      );
    });

    it('keeps every robot on its own half, facing the goal it attacks', () => {
      for (const { slot, pose } of placements) {
        const team = teams[slot]!;
        const attacksYellow = (team === 'home') === (state.homeAttacks === 'yellow');
        const attackSide = attacksYellow ? spec.yellowGoalSide : -spec.yellowGoalSide;
        expect(Math.sign(pose.x)).toBe(-attackSide);
        expect(Math.cos(pose.yaw)).toBeCloseTo(attackSide, 6);
      }
    });

    it('keeps the defending team at least 30 cm from the ball', () => {
      for (const { slot, pose } of placements) {
        if (teams[slot] === kick) continue;
        expect(Math.hypot(pose.x, pose.z) - R).toBeGreaterThanOrEqual(0.3);
      }
    });

    it('never overlaps robots or puts one fully inside a penalty area', () => {
      for (const a of placements) {
        expect(fullyInsidePenalty(spec, a.pose.x, a.pose.z, R)).toBe(false);
        for (const b of placements) {
          if (a.slot < b.slot)
            expect(Math.hypot(a.pose.x - b.pose.x, a.pose.z - b.pose.z)).toBeGreaterThan(2 * R);
        }
      }
    });
  },
);
