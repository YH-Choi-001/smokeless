import { defaultMatchConfig, type MatchState, type RefereeLogEntry } from '@rcj/protocol';
import { describe, expect, it } from 'vitest';
import { lackOfProgressCount, matchCues, refereeCue } from './cues';

const base: MatchState = {
  phase: 'kickoff',
  half: 1,
  clockS: 0,
  breakS: 0,
  score: { home: 0, away: 0 },
  kickoffTeam: 'home',
  homeAttacks: 'yellow',
  config: defaultMatchConfig(),
};
const at = (patch: Partial<MatchState>): MatchState => ({ ...base, ...patch });
const whistles = (prev: MatchState | null, next: MatchState | null) =>
  matchCues(prev, next).map((c) => (c.kind === 'whistle' ? c.whistle : c.text));

describe('match whistles', () => {
  it('whistles play on, goals, half-time and full time', () => {
    expect(whistles(at({ phase: 'kickoff' }), at({ phase: 'playing' }))).toEqual(['start']);
    expect(
      whistles(at({ phase: 'playing' }), at({ phase: 'kickoff', score: { home: 1, away: 0 } })),
    ).toEqual(['goal']);
    expect(whistles(at({ phase: 'playing' }), at({ phase: 'halftime' }))).toEqual(['halftime']);
    expect(whistles(at({ phase: 'playing', half: 2 }), at({ phase: 'finished' }))).toEqual([
      'fulltime',
    ]);
  });

  it('stays quiet when nothing changes, and outside a match', () => {
    expect(whistles(at({ phase: 'playing' }), at({ phase: 'playing', clockS: 3 }))).toEqual([]);
    expect(whistles(null, at({}))).toEqual([]);
    expect(whistles(at({}), null)).toEqual([]);
  });
});

describe('referee calls', () => {
  const entry = (kind: RefereeLogEntry['kind'], slot?: number): RefereeLogEntry => ({
    t: 1,
    half: 1,
    clockS: 1,
    kind,
    ...(slot === undefined ? {} : { slot }),
    detail: '',
    auto: true,
  });
  const text = (e: RefereeLogEntry) => {
    const cue = refereeCue(e);
    return cue?.kind === 'speak' ? cue.text : null;
  };

  it('speaks penalty and ball calls, naming the robot', () => {
    expect(text(entry('outOfBounds', 1))).toBe('Number 2 out');
    expect(text(entry('pushedOut', 2))).toBe('Robot 3, pushed out');
    expect(text(entry('damaged', 0))).toBe('Robot 1, damaged');
    expect(text(entry('returned', 3))).toBe('Robot 4, back in play');
    expect(text(entry('multipleDefense', 2))).toBe('Robot 3, multiple defence');
    expect(text(entry('pushing'))).toBe('Pushing');
    expect(text(entry('lackOfProgress'))).toBe('Lack of progress');
    expect(text(entry('neutralKickoff'))).toBe('Neutral kick-off');
    expect(text(entry('outOfReach'))).toBe('Ball out of reach');
  });

  it('does not speak goals (whistled) or bookkeeping', () => {
    for (const kind of ['goal', 'goalEntry', 'penaltiesCleared', 'ballPlaced', 'robotPlaced'])
      expect(refereeCue(entry(kind as RefereeLogEntry['kind'], 0))).toBeNull();
  });
});

describe('lack-of-progress count', () => {
  /** What is said when checked every 10 ms from `from` to the due time (call due at 20 s). */
  function said(count: number, from = 10) {
    const out: string[] = [];
    let last = Infinity;
    for (let now = from; now < 20; now += 0.01) {
      const say = lackOfProgressCount(20, now, count, last);
      if (say) {
        last = say.n;
        out.push(`${now.toFixed(2)} ${say.text}`);
      }
    }
    return out;
  }

  it('counts down one second apart before the call (2026: 3, 2018: 5)', () => {
    expect(said(3)).toEqual(['17.00 Lack of progress in 3', '18.00 2', '19.00 1']);
    expect(said(5).map((s) => s.split(' ').slice(1).join(' '))).toEqual([
      'Lack of progress in 5',
      '4',
      '3',
      '2',
      '1',
    ]);
  });

  it('joins a count already under way with the full phrase', () => {
    expect(said(3, 18.5)).toEqual(['18.50 Lack of progress in 2', '19.00 1']);
  });

  it('says nothing before the count or once the call is due', () => {
    expect(lackOfProgressCount(20, 16.5, 3, Infinity)).toBeNull();
    expect(lackOfProgressCount(20, 20, 3, 1)).toBeNull();
  });
});
