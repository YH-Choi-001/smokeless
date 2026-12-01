import { getFieldSpec, neutralSpots } from '@rcj/field-specs';
import { defaultMatchConfig, type GoalColor, type MatchState, type RuleSet } from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { initialMatchState, reduceMatch } from './match';
import { REFEREE_PARAMS } from './params';
import {
  applyHumanCall,
  initialRefereeState,
  refereeOnHumanGoal,
  refereeOnKickoff,
  stepReferee,
  type RefereeRobot,
  type RefereeState,
  type RefereeView,
} from './referee';

const R = 0.105;

/** Home (slots 0, 1) attacks yellow at +X; away (2, 3) defends +X. */
function playing(ruleSet: RuleSet): MatchState {
  const config = { ...defaultMatchConfig(), teams: ['home', 'home', 'away', 'away'] as const };
  let s = initialMatchState({ ...config, teams: [...config.teams] });
  s = reduceMatch(s, { type: 'start' }, ruleSet).state;
  return reduceMatch(s, { type: 'whistle' }, ruleSet).state;
}

type RobotIn = Partial<RefereeRobot> & { slot: number; x: number; z: number };
function view(
  ruleSet: RuleSet,
  robots: RobotIn[],
  ball = { x: 0, z: 0 },
  t = 10,
  goalTouches: GoalColor[] = [],
): RefereeView {
  return {
    t,
    spec: getFieldSpec(ruleSet),
    ruleSet,
    penaltyDurationS: 60,
    ball: { ...ball, radius: 0.021 },
    robots: robots.map((r) => ({
      team: r.slot < 2 ? 'home' : 'away',
      onField: true,
      yaw: 0,
      programDead: false,
      ...r,
    })),
    goalTouches,
  };
}

/** Steps the referee from t0 to t1 (every 10 ms) with a fixed scene; returns all output. */
function hold(
  ruleSet: RuleSet,
  robots: RobotIn[],
  ball: { x: number; z: number },
  t0: number,
  t1: number,
  state?: RefereeState,
) {
  const match = playing(ruleSet);
  let s = state ?? initialRefereeState('auto', t0);
  const commands = [];
  const events = [];
  for (let t = t0; t <= t1 + 1e-9; t += 0.01) {
    const out = stepReferee(view(ruleSet, robots, ball, t), s, match);
    s = out.state;
    commands.push(...out.commands);
    events.push(...out.matchEvents);
  }
  return { state: s, commands, events };
}

const both: RuleSet[] = ['2018', '2026'];
const isNeutralSpot = (rs: RuleSet, p: { x: number; z: number }) =>
  neutralSpots(getFieldSpec(rs)).some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1e-9);

describe.each(both)('automatic referee (%s rules)', (rs) => {
  const spec = getFieldSpec(rs);
  const gl = spec.playLength / 2;
  const sw = spec.playWidth / 2;

  it('awards a goal to the team attacking the goal the ball touched', () => {
    const out = stepReferee(
      view(rs, [{ slot: 0, x: 0, z: 0.5 }], { x: 0.9, z: 0 }, 10, ['yellow']),
      initialRefereeState('auto'),
      playing(rs),
    );
    expect(out.matchEvents).toEqual([{ type: 'goal', team: 'home' }]);
    expect(out.state.log.at(-1)?.kind).toBe('goal');
  });

  it('does nothing in human mode', () => {
    const out = stepReferee(
      view(rs, [{ slot: 0, x: 0, z: 0.5 }], { x: 0.9, z: 0 }, 10, ['yellow']),
      initialRefereeState('human'),
      playing(rs),
    );
    expect(out.matchEvents).toEqual([]);
  });

  it('calls out of bounds per the edition, and returns the robot after the penalty', () => {
    // 2018: whole body beyond the white line. 2026: touching a wall.
    const out =
      rs === '2018'
        ? { slot: 0, x: 0, z: sw + R + 0.01 }
        : { slot: 0, x: 0, z: sw + spec.outerArea - R };
    const { state, commands } = hold(
      rs,
      [out, { slot: 2, x: 0.5, z: -0.5 }],
      { x: 0, z: 0 },
      10,
      10.02,
    );
    expect(commands).toContainEqual({ kind: 'removeRobot', slot: 0 });
    expect(state.penalties).toHaveLength(1);
    expect(state.penalties[0]!.reason).toBe('outOfBounds');
    // Off the field now; 60 s later it returns to a neutral spot.
    const after = hold(
      rs,
      [
        { ...out, onField: false },
        { slot: 2, x: 0.5, z: -0.5 },
      ],
      { x: 0.4, z: 0.3 },
      70.05,
      70.06,
      state,
    );
    const place = after.commands.find((c) => c.kind === 'placeRobot');
    expect(place).toBeDefined();
    if (place?.kind === 'placeRobot') {
      expect(isNeutralSpot(rs, place.pose)).toBe(true);
      if (rs === '2026') expect(Math.cos(place.pose.yaw)).toBeCloseTo(-1); // faces its own goal (−X)
    }
    expect(after.state.penalties).toHaveLength(0);
  });

  it('keeps an unchanged penalty as the same object from step to step', () => {
    // The sim worker posts the match to the UI only when a penalty entry changes, comparing
    // entries by reference (stepReferee copies the list itself on every step).
    const out =
      rs === '2018'
        ? { slot: 0, x: 0, z: sw + R + 0.01 }
        : { slot: 0, x: 0, z: sw + spec.outerArea - R };
    const { state } = hold(rs, [out, { slot: 2, x: 0.5, z: -0.5 }], { x: 0, z: 0 }, 10, 10.02);
    const penalty = state.penalties[0];
    expect(penalty).toBeDefined();
    const later = hold(
      rs,
      [
        { ...out, onField: false },
        { slot: 2, x: 0.5, z: -0.5 },
      ],
      { x: 0, z: 0 },
      10.03,
      11,
      state,
    );
    expect(later.state.penalties).toHaveLength(1);
    expect(later.state.penalties[0]).toBe(penalty);
  });

  it('does not call out of bounds for a robot only partly over the line', () => {
    const { commands } = hold(rs, [{ slot: 0, x: 0, z: sw }], { x: 0.3, z: 0 }, 10, 10.05);
    if (rs === '2018') expect(commands).toEqual([]);
  });

  it('waives the penalty when an opponent pushed the robot out', () => {
    const outPos =
      rs === '2018' ? { x: 0, z: sw + R + 0.01 } : { x: 0, z: sw + spec.outerArea - R };
    // At t = 10 the opponent touches it inside; at t = 10.2 it is out.
    const s1 = hold(
      rs,
      [
        { slot: 0, x: 0, z: 0.4 },
        { slot: 2, x: 0, z: 0.4 - 2 * R },
      ],
      { x: -0.5, z: 0 },
      10,
      10,
    );
    const s2 = hold(
      rs,
      [
        { slot: 0, ...outPos },
        { slot: 2, x: 0, z: 0.3 },
      ],
      { x: -0.5, z: 0 },
      10.2,
      10.2,
      s1.state,
    );
    expect(s2.commands.filter((c) => c.kind === 'removeRobot')).toEqual([]);
    expect(s2.state.log.at(-1)?.kind).toBe('pushedOut');
    const place = s2.commands.find((c) => c.kind === 'placeRobot');
    expect(place?.kind).toBe('placeRobot');
    if (place?.kind !== 'placeRobot') return;
    // Back inside the field, and clear of the opponent that pushed it (put back on top of it, the
    // physics shoved it straight back out and it was then called out of bounds).
    expect(Math.abs(place.pose.z) + R).toBeLessThan(sw);
    expect(Math.hypot(place.pose.x, place.pose.z - 0.3)).toBeGreaterThanOrEqual(2 * R);

    // Pushed out again 2 s later (a fresh contact): waived again.
    const s3 = hold(
      rs,
      [
        { slot: 0, x: 0, z: 0.4 },
        { slot: 2, x: 0, z: 0.4 - 2 * R },
      ],
      { x: -0.5, z: 0 },
      12,
      12,
      s2.state,
    );
    const s4 = hold(
      rs,
      [
        { slot: 0, ...outPos },
        { slot: 2, x: 0, z: 0.3 },
      ],
      { x: -0.5, z: 0 },
      12.2,
      12.2,
      s3.state,
    );
    expect(s4.commands.filter((c) => c.kind === 'removeRobot')).toEqual([]);
    expect(s4.state.log.at(-1)?.kind).toBe('pushedOut');

    // Going out again on its own soon after being put back (no opponent contact since): out.
    const s5 = hold(
      rs,
      [
        { slot: 0, ...outPos },
        { slot: 2, x: 0, z: -0.3 },
      ],
      { x: -0.5, z: 0 },
      13,
      13,
      s4.state,
    );
    expect(s5.commands).toContainEqual({ kind: 'removeRobot', slot: 0 });
    expect(s5.state.penalties[0]!.reason).toBe('outOfBounds');
    expect(s5.state.log.at(-1)?.detail).toContain('on its own');
  });

  it('puts a pushed-out robot back clear of a crowd at the line', () => {
    const outPos =
      rs === '2018' ? { x: 0, z: sw + R + 0.01 } : { x: 0, z: sw + spec.outerArea - R };
    // Three opponents line the boundary where the robot would be put back.
    const crowd = [
      { slot: 1, x: -2 * R - 0.01, z: sw - R },
      { slot: 2, x: 0, z: sw - R - 0.12 },
      { slot: 3, x: 2 * R + 0.01, z: sw - R },
    ];
    const s1 = hold(rs, [{ slot: 0, x: 0, z: sw - 0.3 }, ...crowd], { x: -0.6, z: 0 }, 10, 10);
    s1.state.lastOpponentContact[0] = 10; // pushed by the middle one
    const s2 = hold(
      rs,
      [{ slot: 0, ...outPos }, ...crowd],
      { x: -0.6, z: 0 },
      10.1,
      10.1,
      s1.state,
    );
    const place = s2.commands.find((c) => c.kind === 'placeRobot');
    expect(place?.kind).toBe('placeRobot');
    if (place?.kind !== 'placeRobot') return;
    for (const o of crowd)
      expect(Math.hypot(place.pose.x - o.x, place.pose.z - o.z)).toBeGreaterThanOrEqual(2 * R);
    expect(Math.abs(place.pose.z) + R).toBeLessThan(sw);
    // Moved no further than needed from "slightly inside" (the gaps beside the crowd are closer).
    const inside = { x: 0, z: sw - R - REFEREE_PARAMS.pushedOutNudge };
    expect(Math.hypot(place.pose.x - inside.x, place.pose.z - inside.z)).toBeLessThan(0.35);
  });

  it('does not waive the robot that did the pushing (the opponent was further out)', () => {
    const outPos =
      rs === '2018' ? { x: 0, z: sw + R + 0.01 } : { x: 0, z: sw + spec.outerArea - R };
    // Slot 2 is the outer robot; slot 0 pushes it from the inside, then drives out itself.
    const s1 = hold(
      rs,
      [
        { slot: 0, x: 0, z: 0.19 },
        { slot: 2, x: 0, z: 0.19 + 2 * R },
      ],
      { x: -0.5, z: 0 },
      10,
      10,
    );
    const s2 = hold(
      rs,
      [
        { slot: 0, ...outPos },
        { slot: 2, x: 0.4, z: 0 },
      ],
      { x: -0.5, z: 0 },
      10.2,
      10.2,
      s1.state,
    );
    expect(s2.commands).toContainEqual({ kind: 'removeRobot', slot: 0 });
  });

  it('does not call lack of progress while no robot is in play', () => {
    const { commands } = hold(
      rs,
      [{ slot: 0, x: -0.4, z: -0.4, onField: false }],
      { x: 0.3, z: 0.2 },
      10,
      25,
    );
    expect(commands).toEqual([]);
  });

  it('deems a robot whose program stopped responding damaged', () => {
    const { state, commands } = hold(
      rs,
      [{ slot: 1, x: -0.3, z: 0.3, programDead: true }],
      { x: 0, z: 0 },
      10,
      12.5,
    );
    expect(commands).toContainEqual({ kind: 'removeRobot', slot: 1 });
    expect(state.penalties[0]!.reason).toBe('damaged');
  });

  it('calls lack of progress after the notice time plus the count, then picks a different spot', () => {
    const count = rs === '2018' ? 5 : 3;
    const ball = { x: 0.3, z: 0.2 };
    const early = hold(rs, [{ slot: 0, x: -0.4, z: -0.4 }], ball, 10, 10 + 2 + count - 0.1);
    expect(early.commands).toEqual([]);
    const first = hold(
      rs,
      [{ slot: 0, x: -0.4, z: -0.4 }],
      ball,
      10 + 2 + count,
      10 + 2 + count,
      early.state,
    );
    const spot1 = first.commands.find((c) => c.kind === 'placeBall');
    expect(spot1).toBeDefined();
    // Still stuck at that spot → the next call moves it elsewhere.
    if (spot1?.kind !== 'placeBall') return;
    const second = hold(
      rs,
      [{ slot: 0, x: -0.4, z: -0.4 }],
      spot1,
      20,
      20 + 2 + count + 0.02,
      first.state,
    );
    const spot2 = second.commands.find((c) => c.kind === 'placeBall');
    expect(spot2).toBeDefined();
    expect(spot2?.kind === 'placeBall' && (spot2.x !== spot1.x || spot2.z !== spot1.z)).toBe(true);
  });

  it('moves the defender further from the ball for multiple defence, and deems it damaged on the third time', () => {
    // Both away robots (defending +X) partly inside their own penalty area; ball nearby.
    const front = gl - spec.penaltyArea.depth;
    const scene = [
      { slot: 2, x: front + 0.05, z: 0.1 },
      { slot: 3, x: front + 0.05, z: -0.3 },
    ];
    const ball = { x: front - 0.15, z: 0.15 };
    // The scene is held still (commands are not applied), so the call repeats.
    const { commands } = hold(rs, scene, ball, 10, 15);
    const robotCalls = commands.filter((c) => c.kind === 'placeRobot' || c.kind === 'removeRobot');
    expect(robotCalls.map((c) => `${c.kind}:${c.slot}`)).toEqual([
      'placeRobot:3', // slot 3 is further from the ball
      'placeRobot:3',
      'removeRobot:3', // third time → damaged
    ]);
  });

  it('never calls multiple defence on attackers in the opponent penalty area', () => {
    // Both home robots (attacking +X) partly inside the away team's penalty area; ball nearby.
    const front = gl - spec.penaltyArea.depth;
    const scene = [
      { slot: 0, x: front + 0.05, z: 0.1 },
      { slot: 1, x: front + 0.05, z: -0.3 },
    ];
    const ball = { x: front - 0.15, z: 0.15 };
    const { commands, state } = hold(rs, scene, ball, 10, 15);
    expect(commands.filter((c) => c.kind === 'placeRobot' || c.kind === 'removeRobot')).toEqual([]);
    expect(state.log.some((e) => e.kind === 'multipleDefense')).toBe(false);
  });

  it('calls lack of progress when robots press on the ball from opposite sides', () => {
    const count = rs === '2018' ? 5 : 3;
    const ballR = 0.021;
    const scene = (t: number) => {
      // The ball jiggles 2 cm in the scramble but makes no progress.
      const ball = { x: 0.3 + 0.02 * Math.sin(t * 7), z: 0.2 };
      return {
        ball,
        robots: [
          { slot: 0, x: ball.x - R - ballR, z: ball.z },
          { slot: 2, x: ball.x + R + ballR, z: ball.z },
        ],
      };
    };
    const match = playing(rs);
    let s = initialRefereeState('auto', 10);
    const calls: number[] = [];
    for (let t = 10; t <= 10 + 2 + count + 0.05; t += 0.01) {
      const { ball, robots } = scene(t);
      const out = stepReferee(view(rs, robots, ball, t), s, match);
      s = out.state;
      if (out.commands.some((c) => c.kind === 'placeBall')) calls.push(t);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!).toBeGreaterThan(10 + 2 + count - 0.05);
  });

  it('reports when lack of progress falls due, and clears it once the ball moves', () => {
    const count = rs === '2018' ? 5 : 3;
    const robot = { slot: 0, x: -0.4, z: -0.4 };
    const still = hold(rs, [robot], { x: 0.3, z: 0.2 }, 10, 11);
    expect(still.state.lackOfProgressDueAt).toBeCloseTo(10 + 2 + count, 6);
    // The ball rolls away: the stalemate restarts from where it is now.
    const moved = hold(rs, [robot], { x: 0.1, z: 0.2 }, 11.01, 11.01, still.state);
    expect(moved.state.lackOfProgressDueAt).toBeCloseTo(11.01 + 2 + count, 6);
    // No robot in play: no lack of progress to count towards.
    const empty = hold(rs, [{ ...robot, onField: false }], { x: 0.3, z: 0.2 }, 10, 11);
    expect(empty.state.lackOfProgressDueAt).toBeNull();
  });

  it('calls lack of progress on a robot pinning the ball against a wall', () => {
    // 2018: the 30 cm outer area puts a robot that pins the ball at the wall completely beyond
    // the line (out of bounds); see the outer-area test below.
    if (rs === '2018') return;
    const count = 3; // 2026 §2.7.2
    const ballR = 0.021;
    const wallZ = sw + spec.outerArea;
    const ball = { x: 0.3, z: wallZ - ballR };
    const robot = { slot: 0, x: 0.3, z: ball.z - R - ballR };
    const early = hold(rs, [robot], ball, 10, 10 + 2 + count - 0.05);
    expect(early.commands).toEqual([]);
    const due = hold(rs, [robot], ball, 10 + 2 + count, 10 + 2 + count, early.state);
    expect(due.commands.filter((c) => c.kind === 'placeBall')).toHaveLength(1);
  });

  it('2018: a ball stuck in the outer area beside the field is lack of progress, not out of reach', () => {
    if (rs !== '2018') return;
    const count = 5; // R2018 §1.9
    // 10 cm beyond the side line: a robot with 3/4 of its body over the line can reach it.
    const ball = { x: 0.3, z: sw + 0.1 };
    const robot = { slot: 0, x: -0.5, z: 0 };
    const early = hold(rs, [robot], ball, 10, 10 + 2 + count - 0.05);
    expect(early.commands).toEqual([]);
    expect(early.state.log.filter((e) => e.kind === 'outOfReach')).toEqual([]);
    const due = hold(rs, [robot], ball, 10 + 2 + count, 10 + 2 + count, early.state);
    expect(due.commands.filter((c) => c.kind === 'placeBall')).toHaveLength(1);
    expect(due.state.log.at(-1)?.kind).toBe('lackOfProgress');
    // Beside the goal, past the goal line but not behind the goal: lack of progress too.
    const corner = hold(
      rs,
      [robot],
      { x: gl + 0.15, z: spec.goal.innerWidth / 2 + 0.1 },
      10,
      10 + 2 + count,
    );
    expect(corner.state.log.map((e) => e.kind)).toEqual(['lackOfProgress']);
  });

  it('2018: a ball behind a goal is out of reach after a count of five', () => {
    if (rs !== '2018') return;
    const behind = gl + spec.goal.innerDepth + spec.goal.panelThickness + 0.05;
    const robot = { slot: 0, x: -0.5, z: 0 };
    const early = hold(rs, [robot], { x: behind, z: 0.1 }, 10, 14.95);
    expect(early.commands).toEqual([]);
    const due = hold(rs, [robot], { x: behind, z: 0.1 }, 15, 15, early.state);
    expect(due.state.log.at(-1)?.kind).toBe('outOfReach');
    const place = due.commands.find((c) => c.kind === 'placeBall');
    expect(place?.kind === 'placeBall' && isNeutralSpot(rs, place)).toBe(true);
  });

  it('calls lack of progress on a robot holding a still ball, but not on a contest that moves', () => {
    const count = rs === '2018' ? 5 : 3;
    const ballR = 0.021;
    const robot = { slot: 0, x: 0.3 - R - ballR, z: 0.2 };
    const ball = { x: 0.3, z: 0.2 };
    const early = hold(rs, [robot], ball, 10, 10 + 2 + count - 0.05);
    expect(early.commands).toEqual([]);
    const due = hold(rs, [robot], ball, 10 + 2 + count, 10 + 2 + count, early.state);
    expect(due.commands.filter((c) => c.kind === 'placeBall')).toHaveLength(1);
    // Two robots shove the ball along at 5 cm/s: progress, not a stalemate.
    const match = playing(rs);
    let s = initialRefereeState('auto', 10);
    for (let t = 10; t <= 20; t += 0.01) {
      const bx = -0.2 + 0.05 * (t - 10);
      const robots = [
        { slot: 0, x: bx - R - ballR, z: 0.2 },
        { slot: 2, x: bx + R + ballR, z: 0.2 },
      ];
      const out = stepReferee(view(rs, robots, { x: bx, z: 0.2 }, t), s, match);
      s = out.state;
      expect(out.commands).toEqual([]);
    }
  });

  it('calls pushing through the ball (attacker and defender both touching it)', () => {
    const ballR = 0.021;
    const front = gl - spec.penaltyArea.depth;
    const defender =
      rs === '2018'
        ? { slot: 2, x: gl - spec.penaltyArea.depth / 2, z: 0 }
        : { slot: 2, x: front + 0.05, z: 0 };
    // The ball sits between them: they do not touch each other directly.
    const ball = { x: defender.x - R - ballR, z: 0 };
    const attacker = { slot: 0, x: ball.x - R - ballR, z: 0 };
    const { state } = hold(rs, [defender, attacker], ball, 10, 10.4);
    expect(state.log.some((e) => e.kind === 'pushing')).toBe(true);
  });

  it('calls pushing at the penalty area and moves the ball (2018: only against the goalie)', () => {
    const front = gl - spec.penaltyArea.depth;
    // Away robot in its own area (fully inside in 2018 = goalie); home attacker touching it and the ball.
    const defender =
      rs === '2018'
        ? { slot: 2, x: gl - spec.penaltyArea.depth / 2, z: 0 }
        : { slot: 2, x: front + 0.05, z: 0 };
    const attacker = { slot: 0, x: defender.x - 2 * R, z: 0 };
    const ball = { x: attacker.x + 0.01, z: R + 0.02 };
    const { commands, state } = hold(rs, [defender, attacker], ball, 10, 10.4);
    expect(commands.filter((c) => c.kind === 'placeBall')).toHaveLength(1);
    expect(state.log.some((e) => e.kind === 'pushing')).toBe(true);
  });
});

describe('human referee goals', () => {
  it('logs a goal called from the panel like an automatic one, only while playing', () => {
    const match = playing('2026');
    const s = refereeOnHumanGoal(initialRefereeState('human', 0), 12, match, 'home', '2026');
    expect(s.log).toHaveLength(1);
    expect(s.log[0]).toMatchObject({
      t: 12,
      kind: 'goal',
      team: 'home',
      goal: match.homeAttacks,
      auto: false,
    });
    const kickoff = { ...match, phase: 'kickoff' as const };
    expect(refereeOnHumanGoal(s, 13, kickoff, 'away', '2026').log).toHaveLength(1);
  });
});

describe('edition-specific rules', () => {
  it('2018: the goalie loses its status as soon as any part of it leaves the penalty area', () => {
    const spec = getFieldSpec('2018');
    const gl = spec.playLength / 2;
    const ballR = 0.021;
    // Away (slot 2) defends +X. Completely inside → goalie.
    const s1 = hold('2018', [{ slot: 2, x: gl - 0.15, z: 0 }], { x: 0, z: 0 }, 10, 10);
    expect(s1.state.goalie.away).toBe(2);
    // A step forward: still partly inside, but no longer the goalie, so an attacker touching it
    // through the ball is not pushing.
    const goalie = { slot: 2, x: gl - 0.25, z: 0 };
    const ball = { x: goalie.x - R - ballR, z: 0 };
    const attacker = { slot: 0, x: ball.x - R - ballR, z: 0 };
    const s2 = hold('2018', [goalie, attacker], ball, 10.01, 10.5, s1.state);
    expect(s2.state.goalie.away).toBeNull();
    expect(s2.state.log.some((e) => e.kind === 'pushing')).toBe(false);
  });

  it('2018: a teammate already inside takes over only after leaving and re-entering', () => {
    const spec = getFieldSpec('2018');
    const gl = spec.playLength / 2;
    const ball = { x: -0.5, z: 0 };
    const inside = (slot: number, z: number) => ({ slot, x: gl - 0.15, z });
    const partly = (slot: number, z: number) => ({ slot, x: gl - 0.25, z });
    // Slot 2 enters first; slot 3 follows while 2 is goalie.
    let s = hold('2018', [inside(2, 0.2)], ball, 10, 10).state;
    s = hold('2018', [inside(2, 0.2), inside(3, -0.2)], ball, 10.01, 10.01, s).state;
    expect(s.goalie.away).toBe(2);
    // Slot 2 steps partly out: no goalie, although slot 3 is completely inside.
    s = hold('2018', [partly(2, 0.2), inside(3, -0.2)], ball, 10.02, 10.02, s).state;
    expect(s.goalie.away).toBeNull();
    // Slot 3 steps partly out and back in: now it is the goalie.
    s = hold('2018', [partly(2, 0.2), partly(3, -0.2)], ball, 10.03, 10.03, s).state;
    s = hold('2018', [partly(2, 0.2), inside(3, -0.2)], ball, 10.04, 10.04, s).state;
    expect(s.goalie.away).toBe(3);
  });

  it('2026: completely inside a penalty area is out of bounds; partly inside is not', () => {
    const spec = getFieldSpec('2026');
    const gl = spec.playLength / 2;
    const inside = hold('2026', [{ slot: 0, x: -(gl - 0.12), z: 0 }], { x: 0.5, z: 0.5 }, 10, 10);
    expect(inside.commands).toContainEqual({ kind: 'removeRobot', slot: 0 });
    const partly = hold('2026', [{ slot: 0, x: -(gl - 0.25), z: 0 }], { x: 0.5, z: 0.5 }, 10, 10);
    expect(partly.commands).toEqual([]);
  });

  it('2018: three goal entries within 20 s → damaged', () => {
    const gl = getFieldSpec('2018').playLength / 2;
    let s: RefereeState | undefined;
    let removed = false;
    for (let i = 0; i < 3; i++) {
      const inGoal = hold(
        '2018',
        [{ slot: 0, x: gl - R + 0.03, z: 0 }],
        { x: 0, z: 0.4 },
        10 + i * 4,
        10 + i * 4,
        s,
      );
      const outGoal = hold(
        '2018',
        [{ slot: 0, x: gl - 0.3, z: 0 }],
        { x: 0, z: 0.45 },
        11 + i * 4,
        11 + i * 4,
        inGoal.state,
      );
      s = outGoal.state;
      removed ||= inGoal.commands.some((c) => c.kind === 'removeRobot');
    }
    expect(removed).toBe(true);
  });

  it('2018: all robots out of bounds → penalties dropped and a neutral kick-off', () => {
    const sw = getFieldSpec('2018').playWidth / 2;
    const { events } = hold(
      '2018',
      [{ slot: 0, x: 0, z: sw + R + 0.02 }],
      { x: 0, z: 0 },
      10,
      10.02,
    );
    expect(events).toContainEqual({ type: 'neutralKickoff' });
  });

  it('2018 multiple defence only when the ball is near the penalty area', () => {
    const spec = getFieldSpec('2018');
    const front = spec.playLength / 2 - spec.penaltyArea.depth;
    const scene = [
      { slot: 2, x: front + 0.05, z: 0.1 },
      { slot: 3, x: front + 0.05, z: -0.3 },
    ];
    const far = hold('2018', scene, { x: -0.6, z: 0.3 }, 10, 11.5);
    expect(far.commands.filter((c) => c.kind === 'placeRobot')).toEqual([]);
  });
});

describe('human referee', () => {
  it('executes calls like the automatic referee, logged as human decisions', () => {
    const match = playing('2026');
    const v = view(
      '2026',
      [
        { slot: 0, x: 0.3, z: 0.3 },
        { slot: 2, x: -0.3, z: -0.3 },
      ],
      { x: 0.1, z: 0.1 },
      10,
    );
    let out = applyHumanCall(v, initialRefereeState('human'), match, {
      kind: 'outOfBounds',
      slot: 0,
    });
    expect(out.commands).toEqual([{ kind: 'removeRobot', slot: 0 }]);
    expect(out.state.log.at(-1)).toMatchObject({ kind: 'outOfBounds', auto: false, slot: 0 });
    // Penalties do not expire by themselves in human mode; the referee returns the robot.
    const later = stepReferee(
      view('2026', [{ slot: 0, x: 0.3, z: 0.3, onField: false }], { x: 0.1, z: 0.1 }, 100),
      out.state,
      match,
    );
    expect(later.commands).toEqual([]);
    out = applyHumanCall(
      view('2026', [{ slot: 0, x: 0.3, z: 0.3, onField: false }], { x: 0.1, z: 0.1 }, 100),
      out.state,
      match,
      {
        kind: 'returnRobot',
        slot: 0,
      },
    );
    expect(out.commands[0]?.kind).toBe('placeRobot');
    out = applyHumanCall(v, out.state, match, { kind: 'lackOfProgress' });
    expect(out.commands[0]?.kind).toBe('placeBall');
    out = applyHumanCall(v, out.state, match, { kind: 'neutralKickoff' });
    expect(out.matchEvents).toEqual([{ type: 'neutralKickoff' }]);
  });

  it('kick-off clears penalties', () => {
    const match = playing('2018');
    const v = view('2018', [{ slot: 0, x: 0.3, z: 0.3 }], { x: 0, z: 0 }, 10);
    const out = applyHumanCall(v, initialRefereeState('human'), match, {
      kind: 'damaged',
      slot: 0,
    });
    const s = refereeOnKickoff(out.state, 12, match, '2018');
    expect(s.penalties).toEqual([]);
    expect(s.log.at(-1)?.kind).toBe('penaltiesCleared');
  });
});
