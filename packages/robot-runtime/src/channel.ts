/**
 * How a running robot program talks to the simulation. The browser uses a SharedArrayBuffer
 * lockstep channel (sab.ts); headless tests use a direct channel (direct.ts).
 */
export interface RobotChannel {
  /** Robot clock (µs since the program started). */
  timeUs(): number;
  /** Advances the robot clock; returns once the simulation has caught up (may block). */
  advance(us: number): void;
  readSensor(kind: number, index: number): number;
  writeActuator(kind: number, index: number, value: number): void;
  serialWrite(bytes: Uint8Array): void;
}

/** Thrown inside host calls to unwind a running program when it is stopped. */
export class StopSignal extends Error {
  constructor() {
    super('robot program stopped');
    this.name = 'StopSignal';
  }
}

/** Thrown by `proc_exit` (e.g. `exit()` or returning from `main`). */
export class ExitSignal extends Error {
  constructor(readonly code: number) {
    super(`robot program exited with code ${code}`);
    this.name = 'ExitSignal';
  }
}
