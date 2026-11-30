import { z } from 'zod';

/** Field geometry/markings edition (CLAUDE.md R8). */
export const FieldEditionSchema = z.enum(['2018', '2026']);
export type FieldEdition = z.infer<typeof FieldEditionSchema>;

/** Referee rule set (CLAUDE.md R9). Independent of the field edition; defaults to it. */
export const RuleSetSchema = z.enum(['2018', '2026']);
export type RuleSet = z.infer<typeof RuleSetSchema>;

/**
 * Ball choice (CLAUDE.md R4).
 * - `large-ir`: 74 mm grey pulsed IR ball (RCJ-05R)
 * - `golf-ir`: 42 mm orange IR golf ball
 */
export const BallTypeSchema = z.enum(['large-ir', 'golf-ir']);
export type BallType = z.infer<typeof BallTypeSchema>;

export const GoalColorSchema = z.enum(['yellow', 'blue']);
export type GoalColor = z.infer<typeof GoalColorSchema>;

export const SimConfigSchema = z.object({
  schemaVersion: z.literal(1),
  fieldEdition: FieldEditionSchema,
  ruleSet: RuleSetSchema,
  ballType: BallTypeSchema,
  /** Fixed physics rate. CLAUDE.md §4: ≥ 500 Hz by default. */
  physicsHz: z.number().int().min(120).max(2000),
  /** Seed for every PRNG stream in the simulation. */
  seed: z.number().int().nonnegative(),
});
export type SimConfig = z.infer<typeof SimConfigSchema>;

export const DEFAULT_PHYSICS_HZ = 500;

/** The ball that edition was played with: large IR ball until 2025, IR golf ball from 2026. */
export function defaultBallFor(edition: FieldEdition): BallType {
  return edition === '2018' ? 'large-ir' : 'golf-ir';
}

export function defaultSimConfig(
  overrides: Partial<Omit<SimConfig, 'schemaVersion'>> = {},
): SimConfig {
  const fieldEdition = overrides.fieldEdition ?? '2026';
  return SimConfigSchema.parse({
    schemaVersion: 1,
    fieldEdition,
    ruleSet: overrides.ruleSet ?? fieldEdition,
    ballType: overrides.ballType ?? defaultBallFor(fieldEdition),
    physicsHz: overrides.physicsHz ?? DEFAULT_PHYSICS_HZ,
    seed: overrides.seed ?? 1,
  });
}
