import type { GoalColor, SimConfig } from './config';

/** Main thread → sim worker. */
export type ToSimMessage =
  | { type: 'init'; config: SimConfig }
  | { type: 'setRunning'; running: boolean }
  | { type: 'setSpeed'; speed: number }
  | { type: 'step'; steps: number }
  | { type: 'resetBall' }
  | { type: 'placeBall'; x: number; z: number }
  /** Sets the ball's horizontal velocity (m/s); a stand-in for kicks until robots exist. */
  | { type: 'setBallVelocity'; vx: number; vz: number };

/** Events detected by the physics layer (not referee decisions). */
export type SimEvent = {
  kind: 'ballTouchedGoalBack';
  goal: GoalColor;
  simTime: number;
};

/** Sim worker → main thread. */
export type FromSimMessage =
  | { type: 'ready'; config: SimConfig }
  | { type: 'snapshot'; buffer: Float32Array }
  | { type: 'events'; events: SimEvent[] }
  | { type: 'error'; message: string };
