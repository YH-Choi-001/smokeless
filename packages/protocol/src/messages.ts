import type { GoalColor, SimConfig } from './config';
import type { MatchConfig, MatchEvent, MatchState } from './match';
import type { HumanCall, RefereeMode, RefereeSnapshot } from './referee';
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
  /** re-0°: clear the robot's accumulated gyro drift; heading 0 stays where it was zeroed. */
  | { type: 'clearGyroDrift'; slot: number }
  /** A robot program now drives this slot through the shared lockstep buffer. */
  | { type: 'attachProgram'; slot: number; sab: SharedArrayBuffer }
  | { type: 'detachProgram'; slot: number }
  /** Competition mode with this setup, or null for development mode (no match). */
  | { type: 'setMatch'; config: MatchConfig | null }
  | { type: 'matchEvent'; event: MatchEvent }
  | { type: 'setRefereeMode'; mode: RefereeMode }
  /** A call by the human referee (human mode only). */
  | { type: 'refereeCall'; call: HumanCall };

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
  /** Current match (null in development mode); sent on every change and ~10 Hz for the clock. */
  | { type: 'match'; state: MatchState | null; referee: RefereeSnapshot | null }
  | { type: 'error'; message: string };
