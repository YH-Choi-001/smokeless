/**
 * Starter sketches for the robot slots, one `.ino` file per role (like an Arduino library's
 * `examples/`). `?raw` imports are resolved by Vite and Vitest.
 */
import goalie from './goalie.ino?raw';
import goalie2026 from './goalie2026.ino?raw';
import striker from './striker.ino?raw';
import striker2026 from './striker2026.ino?raw';

export const SKETCH_TEMPLATES = { striker, goalie, striker2026, goalie2026 } as const;

export type SketchTemplate = keyof typeof SKETCH_TEMPLATES;
