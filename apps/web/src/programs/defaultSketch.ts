import { SKETCH_TEMPLATES, type SketchTemplate } from '@rcj/firmware/examples';

/**
 * Starter sketch per robot slot: R1 and R3 strike, R2 and R4 keep goal. R3/R4 run the 2026
 * sketches and R1/R2 the simpler ones, so the two teams play differently (owner decision: two
 * identical 2026 teams lock into a pushing stalemate).
 */
const SLOT_TEMPLATES: readonly SketchTemplate[] = [
  'striker',
  'goalie',
  'striker2026',
  'goalie2026',
];

/** Starter sketch for a robot slot (sources live in `firmware/examples/*.ino`). */
export function defaultSketch(slot: number): string {
  return SKETCH_TEMPLATES[SLOT_TEMPLATES[slot] ?? 'striker'];
}
