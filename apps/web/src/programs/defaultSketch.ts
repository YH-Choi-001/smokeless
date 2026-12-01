import { SKETCH_TEMPLATES, type SketchTemplate } from '@rcj/firmware/examples';

/** Starter role per robot slot: R1 and R3 strike, R2 and R4 keep goal. */
const SLOT_TEMPLATES: readonly SketchTemplate[] = ['striker', 'goalie', 'striker', 'goalie'];

/** Starter sketch for a robot slot (sources live in `firmware/examples/*.ino`). */
export function defaultSketch(slot: number): string {
  return SKETCH_TEMPLATES[SLOT_TEMPLATES[slot] ?? 'striker'];
}
