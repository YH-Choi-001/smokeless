import { z } from 'zod';
import { GoalColorSchema, type GoalColor } from './config';
import { ROBOT_SLOTS } from './robot';

export const TeamSchema = z.enum(['home', 'away']);
export type Team = z.infer<typeof TeamSchema>;

export const otherTeam = (t: Team): Team => (t === 'home' ? 'away' : 'home');
export const otherGoal = (g: GoalColor): GoalColor => (g === 'yellow' ? 'blue' : 'yellow');

/** Match setup (CLAUDE.md R3, R5). */
export const MatchConfigSchema = z.object({
  /** Team of each robot slot; null = not playing. Max 2 robots per team (R3). */
  teams: z.array(TeamSchema.nullable()).length(ROBOT_SLOTS),
  /** R2018 §1.1 and 2026 rules §2.1.1: two halves of 10 minutes, 5-minute break. */
  halfDurationS: z.number().positive(),
  breakDurationS: z.number().nonnegative(),
  /** Countdown timers end halves and the break automatically (R5: optional). */
  useTimers: z.boolean(),
  /** Out-of-bounds / damaged-robot time off the field (both rule sets: 1 minute). */
  penaltyDurationS: z.number().nonnegative(),
  /** Goal the home team attacks in the first half (sides swap at half-time). */
  homeAttacksFirst: GoalColorSchema,
  /** Team kicking off the first half; the other team kicks off the second. */
  kickoffFirst: TeamSchema,
});
export type MatchConfig = z.infer<typeof MatchConfigSchema>;

export function defaultMatchConfig(): MatchConfig {
  return {
    teams: [null, null, null, null],
    halfDurationS: 600,
    breakDurationS: 300,
    useTimers: true,
    penaltyDurationS: 60,
    homeAttacksFirst: 'yellow',
    kickoffFirst: 'home',
  };
}

export interface MatchFormat {
  home: number;
  away: number;
  /** e.g. "2v1"; the larger team first. */
  label: string;
  valid: boolean;
  problem?: string;
}

/** Match format from the team assignment: 1v0, 2v0, 2v1, 2v2 (and 1v1) are valid (R3). */
export function matchFormat(config: Pick<MatchConfig, 'teams'>): MatchFormat {
  const home = config.teams.filter((t) => t === 'home').length;
  const away = config.teams.filter((t) => t === 'away').length;
  const label = `${Math.max(home, away)}v${Math.min(home, away)}`;
  if (home + away === 0)
    return { home, away, label, valid: false, problem: 'Assign at least one robot to a team' };
  if (home > 2 || away > 2)
    return { home, away, label, valid: false, problem: 'At most 2 robots per team' };
  return { home, away, label, valid: true };
}

export type MatchPhase = 'setup' | 'kickoff' | 'playing' | 'halftime' | 'finished';

export interface MatchState {
  phase: MatchPhase;
  half: 1 | 2;
  /** Play time elapsed in the current half (s). */
  clockS: number;
  /** Time elapsed in the half-time break (s). */
  breakS: number;
  score: Record<Team, number>;
  /** Team taking the next (or current) kick-off; null = neutral kick-off (nobody kicks off). */
  kickoffTeam: Team | null;
  /** Goal the home team attacks in the current half. */
  homeAttacks: GoalColor;
  /** Why the match finished early, if it did. */
  endReason?: string;
  config: MatchConfig;
}

export type MatchEvent =
  | { type: 'configure'; config: MatchConfig }
  | { type: 'start' }
  | { type: 'whistle' }
  | { type: 'tick'; dtS: number }
  | { type: 'goal'; team: Team }
  /** Neutral kick-off: all robots ≥ 30 cm from the ball (R2018 §1.11, 2026 §2.3.A). */
  | { type: 'neutralKickoff' }
  | { type: 'endHalf' }
  | { type: 'startSecondHalf' }
  | { type: 'reset' };

/** Side effects the reducer asks the simulation to carry out. */
export type MatchCommand =
  | { kind: 'placeForKickoff' }
  | { kind: 'haltRobots' }
  | { kind: 'releaseRobots' }
  /**
   * At every kick-off (each half, after a goal, neutral; owner requirement, 2026-11-30): every
   * team robot's gyro heading is reset so that 0 faces the goal its team attacks in that half.
   */
  | { kind: 'zeroGyros' };
