import { z } from 'zod';
import { SimConfigSchema } from './config';
import { MatchConfigSchema, TeamSchema } from './match';
import { RefereeLogEntrySchema, RefereeModeSchema } from './referee';
import { ROBOT_SLOTS } from './robot';

/**
 * Serialized records (CLAUDE.md §2 principle 7, §2.1): plain JSON, versioned, validated with zod,
 * self-contained so a future records server can take them unchanged.
 */

const ScoreSchema = z.object({ home: z.number().int().min(0), away: z.number().int().min(0) });
const SlotSchema = z
  .number()
  .int()
  .min(0)
  .max(ROBOT_SLOTS - 1);

/** A finished match: configuration, who played with which code, every referee decision, result. */
export const MatchRecordSchema = z.object({
  schemaVersion: z.literal(1),
  finishedAt: z.string(),
  simConfig: SimConfigSchema,
  matchConfig: MatchConfigSchema,
  refereeMode: RefereeModeSchema,
  score: ScoreSchema,
  /** Score for the result (2026 rules trim it to a 10-goal difference). */
  result: ScoreSchema,
  endReason: z.string().optional(),
  /** SHA-256 of each team robot's compiled sketch (null: it had no compiled program). */
  sketches: z.array(
    z.object({ slot: SlotSchema, team: TeamSchema, sha256: z.string().nullable() }),
  ),
  log: z.array(RefereeLogEntrySchema),
});
export type MatchRecord = z.infer<typeof MatchRecordSchema>;

/**
 * Everything a student sets up, to move it between browsers or share it: the four sketches, the
 * simulation and match setup, the mode and which robots are on the field.
 */
export const WorkspaceSchema = z.object({
  kind: z.literal('rcj-workspace'),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  mode: z.enum(['development', 'competition']),
  simConfig: SimConfigSchema,
  matchConfig: MatchConfigSchema,
  refereeMode: RefereeModeSchema,
  deployed: z.array(z.boolean()).length(ROBOT_SLOTS),
  sketches: z.array(z.string()).length(ROBOT_SLOTS),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;
