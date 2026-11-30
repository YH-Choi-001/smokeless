import {
  defaultMatchConfig,
  type MatchConfig,
  type MatchEvent,
  type MatchState,
} from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { finalScore, initialMatchState, reduceMatch } from './match';

function config(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return { ...defaultMatchConfig(), teams: ['home', 'home', 'away', 'away'], ...overrides };
}

function run(state: MatchState, events: MatchEvent[], ruleSet: '2018' | '2026' = '2026') {
  const commands: string[] = [];
  for (const e of events) {
    const step = reduceMatch(state, e, ruleSet);
    state = step.state;
    commands.push(...step.commands.map((c) => c.kind));
  }
  return { state, commands };
}

const tick = (dtS: number): MatchEvent => ({ type: 'tick', dtS });

describe('match flow', () => {
  it('zeroes the gyros at every kick-off: each half, after a goal, and neutral', () => {
    const zeroes = (events: MatchEvent[], c = config()) =>
      run(initialMatchState(c), events).commands.filter((k) => k === 'zeroGyros').length;
    expect(zeroes([{ type: 'start' }])).toBe(1);
    expect(
      zeroes([
        { type: 'start' },
        { type: 'whistle' },
        { type: 'goal', team: 'home' },
        { type: 'whistle' },
        { type: 'neutralKickoff' },
      ]),
    ).toBe(3);
    // Second half started by the referee, or by the break timer.
    const manual = [{ type: 'start' }, { type: 'whistle' }, { type: 'endHalf' }] as MatchEvent[];
    expect(zeroes([...manual, { type: 'startSecondHalf' }])).toBe(2);
    expect(zeroes([...manual, tick(1e6)], config({ useTimers: true }))).toBe(2);
    // Whistles, half-time and full time do not.
    expect(
      zeroes([...manual, { type: 'startSecondHalf' }, { type: 'whistle' }, { type: 'endHalf' }]),
    ).toBe(2);
  });

  it('starts with a kick-off, plays on the whistle and runs the clock', () => {
    const { state, commands } = run(initialMatchState(config()), [
      { type: 'start' },
      { type: 'whistle' },
      tick(12.5),
    ]);
    expect(state.phase).toBe('playing');
    expect(state.clockS).toBe(12.5);
    expect(commands).toEqual(['haltRobots', 'placeForKickoff', 'zeroGyros', 'releaseRobots']);
  });

  it('does not run the clock before the whistle', () => {
    const { state } = run(initialMatchState(config()), [{ type: 'start' }, tick(30)]);
    expect(state.clockS).toBe(0);
  });

  it('after a goal, the team scored against kicks off', () => {
    const { state, commands } = run(initialMatchState(config({ kickoffFirst: 'home' })), [
      { type: 'start' },
      { type: 'whistle' },
      { type: 'goal', team: 'home' },
    ]);
    expect(state.score).toEqual({ home: 1, away: 0 });
    expect(state.phase).toBe('kickoff');
    expect(state.kickoffTeam).toBe('away');
    expect(commands.slice(-3)).toEqual(['haltRobots', 'placeForKickoff', 'zeroGyros']);
  });

  it('with timers: half-time after the half, then sides swap and the other team kicks off', () => {
    const c = config({
      halfDurationS: 60,
      breakDurationS: 10,
      homeAttacksFirst: 'yellow',
      kickoffFirst: 'home',
    });
    let { state } = run(initialMatchState(c), [{ type: 'start' }, { type: 'whistle' }, tick(59)]);
    expect(state.phase).toBe('playing');
    ({ state } = run(state, [tick(2)]));
    expect(state.phase).toBe('halftime');
    expect(state.clockS).toBe(60);
    ({ state } = run(state, [tick(10)]));
    expect(state.phase).toBe('kickoff');
    expect(state.half).toBe(2);
    expect(state.homeAttacks).toBe('blue');
    expect(state.kickoffTeam).toBe('away');
    ({ state } = run(state, [{ type: 'whistle' }, tick(60)]));
    expect(state.phase).toBe('finished');
  });

  it('without timers: halves end only on request', () => {
    const c = config({ useTimers: false, halfDurationS: 60 });
    let { state } = run(initialMatchState(c), [{ type: 'start' }, { type: 'whistle' }, tick(600)]);
    expect(state.phase).toBe('playing');
    expect(state.clockS).toBe(600);
    ({ state } = run(state, [{ type: 'endHalf' }, tick(999)]));
    expect(state.phase).toBe('halftime');
    ({ state } = run(state, [{ type: 'startSecondHalf' }]));
    expect(state.phase).toBe('kickoff');
    expect(state.half).toBe(2);
  });

  it('2018 rules end the game at a 10-goal difference; 2026 rules trim the final score', () => {
    const goals: MatchEvent[] = [];
    for (let i = 0; i < 12; i++) goals.push({ type: 'goal', team: 'away' }, { type: 'whistle' });
    const start: MatchEvent[] = [{ type: 'start' }, { type: 'whistle' }];
    const r18 = run(initialMatchState(config()), [...start, ...goals], '2018');
    expect(r18.state.phase).toBe('finished');
    expect(r18.state.score.away).toBe(10);
    const r26 = run(initialMatchState(config()), [...start, ...goals], '2026');
    expect(r26.state.phase).toBe('playing');
    expect(r26.state.score.away).toBe(12);
    expect(finalScore(r26.state, '2026')).toEqual({ home: 0, away: 10 });
  });

  it('ignores events that do not apply to the current phase', () => {
    const s0 = initialMatchState(config());
    expect(run(s0, [{ type: 'whistle' }, { type: 'goal', team: 'home' }]).state).toEqual(s0);
    const { state } = run(s0, [
      { type: 'start' },
      { type: 'configure', config: config({ halfDurationS: 1 }) },
    ]);
    expect(state.config.halfDurationS).toBe(600);
  });
});
