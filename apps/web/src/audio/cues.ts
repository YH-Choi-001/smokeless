import type { MatchState, RefereeLogEntry } from '@rcj/protocol';

/** Whistle patterns (synthesized in sounds.ts). */
export type Whistle = 'start' | 'goal' | 'halftime' | 'fulltime';

export type Cue = { kind: 'whistle'; whistle: Whistle } | { kind: 'speak'; text: string };

/**
 * Whistles from match-state changes: play starts (the kick-off whistle), a goal, half-time and
 * full time. Goals are detected from the score, so human and automatic calls sound alike.
 */
export function matchCues(prev: MatchState | null, next: MatchState | null): Cue[] {
  if (!prev || !next) return [];
  const out: Cue[] = [];
  const goals = (m: MatchState) => m.score.home + m.score.away;
  if (goals(next) > goals(prev)) out.push({ kind: 'whistle', whistle: 'goal' });
  if (prev.phase === 'kickoff' && next.phase === 'playing')
    out.push({ kind: 'whistle', whistle: 'start' });
  if (prev.phase !== 'halftime' && next.phase === 'halftime')
    out.push({ kind: 'whistle', whistle: 'halftime' });
  if (prev.phase !== 'finished' && next.phase === 'finished')
    out.push({ kind: 'whistle', whistle: 'fulltime' });
  return out;
}

const robot = (e: RefereeLogEntry) => (e.slot === undefined ? 'Robot' : `Robot ${e.slot + 1}`);

/**
 * What the referee says for a decision: penalty calls (out of bounds, pushed out, damaged,
 * back in play) and ball calls (pushing, lack of progress, multiple defence, neutral kick-off,
 * out of reach). Goals are whistled, not spoken; bookkeeping entries are silent.
 */
export function refereeCue(e: RefereeLogEntry): Cue | null {
  const say = (text: string): Cue => ({ kind: 'speak', text });
  switch (e.kind) {
    case 'outOfBounds':
      // The referee's call: "Number 2 out" (owner, 2026-12-01).
      return say(e.slot === undefined ? 'Out' : `Number ${e.slot + 1} out`);
    case 'pushedOut':
      return say('Pushed out'); // owner, 2026-12-01
    case 'damaged':
      return say(`${robot(e)}, damaged`);
    case 'returned':
      return say(`${robot(e)}, back in play`);
    case 'pushing':
      return say('Pushing');
    case 'lackOfProgress':
      return say('Lack of progress');
    case 'multipleDefense':
      return say('Double defense'); // the referee's call (owner, 2026-12-01)
    case 'neutralKickoff':
      return say('Neutral kick-off');
    case 'outOfReach':
      return say('Ball out of reach');
    case 'goal':
    case 'goalEntry':
    case 'penaltiesCleared':
    case 'ballPlaced':
    case 'robotPlaced':
      return null;
  }
}

/**
 * The referee's lack-of-progress count (owner, 2026-12-01): "Lack of progress in n", then
 * "n−1", … "1" one second apart, ending in the call itself ("Lack of progress", from the log).
 * Given when the call is due, the current sim time and the rule set's count, returns the number
 * to say now, if it is lower than the last one said (`lastSaid`, Infinity before the first).
 */
export function lackOfProgressCount(
  dueAt: number,
  now: number,
  count: number,
  lastSaid: number,
): { n: number; text: string } | null {
  const remaining = dueAt - now;
  if (remaining > count + 1e-6 || remaining <= 0) return null;
  const n = Math.min(count, Math.ceil(remaining - 1e-6));
  if (n < 1 || n >= lastSaid) return null;
  return { n, text: lastSaid === Infinity ? `Lack of progress in ${n}` : `${n}` };
}
