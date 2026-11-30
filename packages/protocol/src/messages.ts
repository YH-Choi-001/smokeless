import type { GoalColor, SimConfig } from './config';
import type { RobotCommand, RobotPlacement, RobotPose } from './robot';

/** Main thread → sim worker. Messages are processed strictly in order. */
export type ToSimMessage =
  | { type: 'init'; config: SimConfig; robots: RobotPlacement[] }
  | { type: 'setRunning'; running: boolean }
  | { type: 'setSpeed'; speed: number }
  | { type: 'step'; steps: number }
  | { type: 'resetBall' }
  | { type: 'placeBall'; x: number; z: number }
  /** Sets the ball's horizontal velocity (m/s); a stand-in for kicks without robots. */
  | { type: 'setBallVelocity'; vx: number; vz: number }
  | { type: 'deployRobot'; slot: number; pose: RobotPose }
  | { type: 'benchRobot'; slot: number }
  | { type: 'placeRobot'; slot: number; pose: RobotPose }
  | { type: 'setRobotCommand'; slot: number; command: RobotCommand }
  /** A robot program now drives this slot through the shared lockstep buffer. */
  | { type: 'attachProgram'; slot: number; sab: SharedArrayBuffer }
  | { type: 'detachProgram'; slot: number };

/** Events detected by the physics layer (not referee decisions). */
export type SimEvent =
  | { kind: 'ballTouchedGoalBack'; goal: GoalColor; simTime: number }
  | { kind: 'kick'; slot: number; simTime: number };

/** Sim worker → main thread. */
export type FromSimMessage =
  | { type: 'ready'; config: SimConfig }
  | { type: 'snapshot'; buffer: Float32Array }
  | { type: 'events'; events: SimEvent[] }
  /** A program has not yielded within the wall-clock budget (e.g. an infinite loop). */
  | { type: 'programResponsiveness'; slot: number; unresponsive: boolean }
  | { type: 'error'; message: string };
