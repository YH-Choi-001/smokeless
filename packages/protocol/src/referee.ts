import { z } from 'zod';
import { GoalColorSchema } from './config';
import { TeamSchema } from './match';
import { ROBOT_SLOTS, type RobotPose } from './robot';

/** CLAUDE.md R6: the automatic referee enforces the rules, or the human is the only referee. */
export const RefereeModeSchema = z.enum(['auto', 'human']);
export type RefereeMode = z.infer<typeof RefereeModeSchema>;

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

export const RefereeCallKindSchema = z.enum([
  'goal',
  'outOfBounds',
  'pushedOut',
  'damaged',
  'returned',
  'pushing',
  'multipleDefense',
  'lackOfProgress',
  'outOfReach',
  'goalEntry',
  'neutralKickoff',
  'penaltiesCleared',
  'ballPlaced',
  'robotPlaced',
]);
export type RefereeCallKind = z.infer<typeof RefereeCallKindSchema>;

/** One referee decision, for the UI log and the match record. */
export const RefereeLogEntrySchema = z.object({
  /** Sim time (s). */
  t: z.number(),
  half: z.union([z.literal(1), z.literal(2)]),
  /** Match clock in the half (s). */
  clockS: z.number(),
  kind: RefereeCallKindSchema,
  slot: z
    .number()
    .int()
    .min(0)
    .max(ROBOT_SLOTS - 1)
    .optional(),
  team: TeamSchema.optional(),
  goal: GoalColorSchema.optional(),
  /** Human-readable explanation, citing the rule. */
  detail: z.string(),
  /** Made by the automatic referee (false = human referee). */
  auto: z.boolean(),
});
export type RefereeLogEntry = z.infer<typeof RefereeLogEntrySchema>;

/** Referee state shown in the UI (sent with the match state). */
export interface RefereeSnapshot {
  mode: RefereeMode;
  penalties: Penalty[];
  log: RefereeLogEntry[];
  /** Automatic referee: sim time when lack of progress will be called (null: no stalemate). */
  lackOfProgressDueAt: number | null;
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
