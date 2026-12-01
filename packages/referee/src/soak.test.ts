import { defaultMatchConfig, defaultSimConfig, type MatchState, type RuleSet } from '@rcj/protocol';
import { SimWorld, jasonPolarCtrl } from '@rcj/sim-core';
import { describe, expect, it } from 'vitest';
import { kickoffPlacements } from './kickoff';
import { initialMatchState, reduceMatch } from './match';
import { initialRefereeState, refereeOnKickoff, stepReferee, type RefereeState } from './referee';

/**
 * Soak test: a 2v2 match of simple ball chasers refereed automatically, with the same glue as the
 * sim worker. Guards against pathological refereeing (call spam, oscillation, false "damaged").
 */
async function playMatch(ruleSet: RuleSet, seconds: number) {
  const world = await SimWorld.create(defaultSimConfig({ fieldEdition: ruleSet, ruleSet }));
  let match: MatchState = initialMatchState({
    ...defaultMatchConfig(),
    teams: ['home', 'home', 'away', 'away'],
  });
  let ref: RefereeState = initialRefereeState('auto');
  const apply = (commands: { kind: string }[]) => {
    for (const c of commands) {
      if (c.kind === 'placeForKickoff') {
        ref = refereeOnKickoff(ref, world.simTime, match, ruleSet);
        world.resetBall();
        for (const p of kickoffPlacements(world.field.spec, match))
          world.deployRobot(p.slot, p.pose);
      }
    }
  };
  const dispatch = (e: Parameters<typeof reduceMatch>[1]) => {
    const step = reduceMatch(match, e, ruleSet);
    match = step.state;
    apply(step.commands);
  };
  dispatch({ type: 'start' });
  dispatch({ type: 'whistle' });

  const steps = Math.round(seconds / world.dt);
  for (let i = 0; i < steps; i++) {
    if (match.phase === 'kickoff') dispatch({ type: 'whistle' });
    // Ball chasers: drive at the ball, holding heading 0 (sloppy enough to cause incidents).
    const b = world.ballPosition();
    for (const slot of [0, 1, 2, 3]) {
      const p = world.robotPose(slot);
      if (!p) continue;
      const bearing = ((Math.atan2(b.z - p.z, b.x - p.x) + p.yaw) * 180) / Math.PI; // clockwise from front
      world.setRobotCommand(slot, {
        motors: jasonPolarCtrl(Math.round(bearing), slot % 2 ? 120 : 170, 0),
        kicker: false,
        dribbler: 0,
      });
    }
    const events = world.step();
    if (match.phase !== 'playing') continue;
    const goals = events.flatMap((e) => (e.kind === 'ballTouchedGoalBack' ? [e.goal] : []));
    const robots = match.config.teams.flatMap((team, slot) => {
      if (!team) return [];
      const pose = world.robotPose(slot);
      const pen = ref.penalties.find((p) => p.slot === slot);
      return [
        {
          slot,
          team,
          onField: !!pose,
          x: pose?.x ?? pen?.removedAt.x ?? 0,
          z: pose?.z ?? pen?.removedAt.z ?? 0,
          yaw: pose?.yaw ?? 0,
          programDead: false,
        },
      ];
    });
    const ball = world.ballPosition();
    const out = stepReferee(
      {
        t: world.simTime,
        spec: world.field.spec,
        ruleSet,
        penaltyDurationS: 60,
        ball: { x: ball.x, z: ball.z, radius: world.ballRadius },
        robots,
        goalTouches: goals,
      },
      ref,
      match,
    );
    ref = out.state;
    for (const c of out.commands) {
      if (c.kind === 'removeRobot') world.benchRobot(c.slot);
      else if (c.kind === 'placeRobot') world.deployRobot(c.slot, c.pose);
      else world.placeBall(c.x, c.z);
    }
    for (const e of out.matchEvents) dispatch(e);
    dispatch({ type: 'tick', dtS: world.dt });
  }
  world.dispose();
  return { match, log: ref.log };
}

describe.each(['2018', '2026'] as const)('automatic referee soak (%s rules)', (ruleSet) => {
  it('referees 90 s of 2v2 play sensibly and deterministically', { timeout: 120_000 }, async () => {
    const a = await playMatch(ruleSet, 90);
    const counts: Record<string, number> = {};
    for (const e of a.log) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
    // Something happened, but no spam: at most one decision per second on average.
    expect(a.log.length).toBeGreaterThan(0);
    expect(a.log.length).toBeLessThan(90);
    // Robots with working programs are never deemed damaged for not responding.
    expect(
      a.log.filter((e) => e.kind === 'damaged' && e.detail.includes('does not respond')),
    ).toEqual([]);
    // A pushed-out robot is put back clear of the scrum, not bounced every step (130–190 waivers
    // in 90 s before the waivers were limited), and not bounced straight back out either: the
    // next call on it comes after it has had time to drive back (it was ~0.3 s when put back on
    // top of its pusher).
    const waived = a.log.filter((e) => e.kind === 'pushedOut');
    for (const e of waived) {
      const next = a.log.find(
        (o) =>
          o.slot === e.slot && o.t > e.t && (o.kind === 'pushedOut' || o.kind === 'outOfBounds'),
      );
      if (next) expect(next.t - e.t).toBeGreaterThan(0.35);
    }
    expect(waived.length).toBeLessThan(60);
    // Penalised robots come back (after a minute, or at a kick-off).
    const removed = a.log.filter((e) => e.kind === 'outOfBounds' || e.kind === 'damaged').length;
    if (removed > 0)
      expect((counts.returned ?? 0) + (counts.penaltiesCleared ?? 0)).toBeGreaterThan(0);
    const b = await playMatch(ruleSet, 90);
    expect(b.log).toEqual(a.log);
  });
});
