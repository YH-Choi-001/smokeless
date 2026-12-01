/**
 * Starter sketches for the robot slots, one `.ino` file per role (like an Arduino library's
 * `examples/`). `?raw` imports are resolved by Vite and Vitest.
 */
import goalie from './goalie.ino?raw';
import striker from './striker.ino?raw';

export const SKETCH_TEMPLATES = { striker, goalie } as const;

export type SketchTemplate = keyof typeof SKETCH_TEMPLATES;
