import type { GoalColor } from './config';
import type { RobotPose } from './robot';
import type { Team } from './match';

/** CLAUDE.md R6: the automatic referee enforces the rules, or the human is the only referee. */
export type RefereeMode = 'auto' | 'human';

export type PenaltyReason = 'outOfBounds' | 'damaged';

/** A robot taken off the field. */
export interface Penalty {
  slot: number;
  reason: PenaltyReason;
  /** Sim time (s) when it was removed. */
  since: number;
  /** Sim time (s) when it may return (auto mode returns it then). */
  until: number;
  /** Where it was taken off (2018 returns it to the nearest free neutral spot). */
  removedAt: { x: number; z: number };
}

export type RefereeCallKind =
  | 'goal'
  | 'outOfBounds'
  | 'pushedOut'
  | 'damaged'
  | 'returned'
  | 'pushing'
  | 'multipleDefense'
  | 'lackOfProgress'
  | 'outOfReach'
  | 'goalEntry'
  | 'neutralKickoff'
  | 'penaltiesCleared'
  | 'ballPlaced'
  | 'robotPlaced';

/** One referee decision, for the UI log and the match record. */
export interface RefereeLogEntry {
  /** Sim time (s). */
  t: number;
  half: 1 | 2;
  /** Match clock in the half (s). */
  clockS: number;
  kind: RefereeCallKind;
  slot?: number;
  team?: Team;
  goal?: GoalColor;
  /** Human-readable explanation, citing the rule. */
  detail: string;
  /** Made by the automatic referee (false = human referee). */
  auto: boolean;
}

/** Referee state shown in the UI (sent with the match state). */
export interface RefereeSnapshot {
  mode: RefereeMode;
  penalties: Penalty[];
  log: RefereeLogEntry[];
}

/** Calls the human referee can make (R6). Goals and kick-offs go through MatchEvent. */
export type HumanCall =
  | { kind: 'outOfBounds'; slot: number }
  | { kind: 'damaged'; slot: number }
  | { kind: 'pushedOut'; slot: number }
  | { kind: 'returnRobot'; slot: number }
  | { kind: 'multipleDefense'; slot: number }
  | { kind: 'pushing' }
  | { kind: 'lackOfProgress' }
  | { kind: 'neutralKickoff' }
  | { kind: 'placeBall'; x: number; z: number }
  | { kind: 'placeRobot'; slot: number; pose: RobotPose };
