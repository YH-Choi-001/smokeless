import {
  ActuatorFrame,
  SensorFrame,
  actuatorFrameIndex,
  initialActuatorFrame,
  sensorFrameIndex,
} from '@rcj/protocol';
import { StopSignal, type RobotChannel } from './channel';

/**
 * Shared memory between the sim worker and one robot worker (CLAUDE.md §2, principle 4).
 *
 * Lockstep protocol:
 *  - The robot runs freely while its clock ≤ sim time. When its clock gets ahead, it publishes
 *    the clock, sets WAITING and blocks on SIM_EPOCH.
 *  - The sim steps only when every attached robot is WAITING with a clock > sim time. It then
 *    reads actuators, steps, writes sensors and the new sim time, bumps SIM_EPOCH and notifies.
 * Each side touches the shared frames only while the other is parked, so runs are deterministic.
 */
export const Ctrl = {
  SIM_EPOCH: 0,
  WAITING: 1,
  STOP: 2,
  ROBOT_SEQ: 3,
  STATE: 4,
  LENGTH: 16,
} as const;

export const RobotState = { STARTING: 0, RUNNING: 1, FINISHED: 2 } as const;

const F64 = {
  SIM_TIME_US: 0,
  ROBOT_TIME_US: 1,
  SENSORS: 8,
  ACTUATORS: 8 + SensorFrame.LENGTH,
  LENGTH: 8 + SensorFrame.LENGTH + ActuatorFrame.LENGTH,
} as const;

const CTRL_BYTES = Ctrl.LENGTH * 4;

export function createRobotSab(): SharedArrayBuffer {
  const sab = new SharedArrayBuffer(CTRL_BYTES + F64.LENGTH * 8);
  new Float64Array(sab, CTRL_BYTES + F64.ACTUATORS * 8, ActuatorFrame.LENGTH).set(
    initialActuatorFrame(),
  );
  return sab;
}

class SabViews {
  readonly ctrl: Int32Array;
  readonly f64: Float64Array;
  readonly sensors: Float64Array;
  readonly actuators: Float64Array;
  constructor(sab: SharedArrayBuffer) {
    this.ctrl = new Int32Array(sab, 0, Ctrl.LENGTH);
    this.f64 = new Float64Array(sab, CTRL_BYTES, F64.LENGTH);
    this.sensors = new Float64Array(sab, CTRL_BYTES + F64.SENSORS * 8, SensorFrame.LENGTH);
    this.actuators = new Float64Array(sab, CTRL_BYTES + F64.ACTUATORS * 8, ActuatorFrame.LENGTH);
  }
}

/** Robot-worker side of the lockstep channel. */
export class SabRobotChannel implements RobotChannel {
  private readonly v: SabViews;
  private robotUs = 0;
  private startUs = 0;
  private pendingSerial: number[] = [];

  constructor(
    sab: SharedArrayBuffer,
    private readonly flushSerial: (bytes: Uint8Array) => void,
    private readonly maxWaitMs = 1000,
  ) {
    this.v = new SabViews(sab);
  }

  /** Call once before running the program: the robot boots at the current sim time. */
  start(): void {
    this.startUs = this.v.f64[F64.SIM_TIME_US]!;
    this.robotUs = this.startUs;
    Atomics.store(this.v.ctrl, Ctrl.STATE, RobotState.RUNNING);
  }

  /** Call when the program has ended for any reason, so the sim stops waiting for it. */
  finish(): void {
    this.flush();
    Atomics.store(this.v.ctrl, Ctrl.STATE, RobotState.FINISHED);
    Atomics.store(this.v.ctrl, Ctrl.WAITING, 0);
    Atomics.add(this.v.ctrl, Ctrl.ROBOT_SEQ, 1);
    Atomics.notify(this.v.ctrl, Ctrl.ROBOT_SEQ);
  }

  timeUs(): number {
    return this.robotUs - this.startUs;
  }

  advance(us: number): void {
    const { ctrl, f64 } = this.v;
    if (Atomics.load(ctrl, Ctrl.STOP) !== 0) throw new StopSignal();
    this.robotUs += us;
    if (this.robotUs <= f64[F64.SIM_TIME_US]!) return; // still within published sim time

    this.flush();
    f64[F64.ROBOT_TIME_US] = this.robotUs;
    Atomics.store(ctrl, Ctrl.WAITING, 1);
    Atomics.add(ctrl, Ctrl.ROBOT_SEQ, 1);
    Atomics.notify(ctrl, Ctrl.ROBOT_SEQ);
    for (;;) {
      const epoch = Atomics.load(ctrl, Ctrl.SIM_EPOCH);
      if (Atomics.load(ctrl, Ctrl.STOP) !== 0) {
        Atomics.store(ctrl, Ctrl.WAITING, 0);
        throw new StopSignal();
      }
      if (f64[F64.SIM_TIME_US]! >= this.robotUs) break;
      Atomics.wait(ctrl, Ctrl.SIM_EPOCH, epoch, this.maxWaitMs);
    }
    Atomics.store(ctrl, Ctrl.WAITING, 0);
  }

  readSensor(kind: number, index: number): number {
    const i = sensorFrameIndex(kind, index);
    return i < 0 ? 0 : this.v.sensors[i]!;
  }

  writeActuator(kind: number, index: number, value: number): void {
    const i = actuatorFrameIndex(kind, index);
    if (i >= 0) this.v.actuators[i] = value;
  }

  serialWrite(bytes: Uint8Array): void {
    for (const b of bytes) this.pendingSerial.push(b);
    if (this.pendingSerial.length >= 512) this.flush();
  }

  private flush(): void {
    if (this.pendingSerial.length === 0) return;
    this.flushSerial(new Uint8Array(this.pendingSerial));
    this.pendingSerial = [];
  }
}

export type WaitResult = 'ready' | 'finished' | 'timeout';

/** Sim-worker side of the lockstep channel. */
export class SabSimEndpoint {
  private readonly v: SabViews;

  constructor(readonly sab: SharedArrayBuffer) {
    this.v = new SabViews(sab);
  }

  /** Sensor frame to fill before `publish()`. */
  get sensors(): Float64Array {
    return this.v.sensors;
  }

  get actuators(): Float64Array {
    return this.v.actuators;
  }

  get state(): number {
    return Atomics.load(this.v.ctrl, Ctrl.STATE);
  }

  /**
   * Waits (up to `budgetMs` of wall time) until the robot is parked ahead of `simTimeUs`, i.e.
   * it has issued every command for the step that starts at `simTimeUs`.
   */
  waitUntilReady(simTimeUs: number, budgetMs: number): WaitResult {
    const { ctrl, f64 } = this.v;
    const deadline = performance.now() + budgetMs;
    for (;;) {
      if (Atomics.load(ctrl, Ctrl.STATE) === RobotState.FINISHED) return 'finished';
      const seq = Atomics.load(ctrl, Ctrl.ROBOT_SEQ);
      if (Atomics.load(ctrl, Ctrl.WAITING) === 1 && f64[F64.ROBOT_TIME_US]! > simTimeUs)
        return 'ready';
      const remaining = deadline - performance.now();
      if (remaining <= 0) return 'timeout';
      Atomics.wait(ctrl, Ctrl.ROBOT_SEQ, seq, remaining);
    }
  }

  /** Publishes the new sim time (sensors must already be written) and wakes the robot. */
  publish(simTimeUs: number): void {
    const { ctrl, f64 } = this.v;
    f64[F64.SIM_TIME_US] = simTimeUs;
    Atomics.add(ctrl, Ctrl.SIM_EPOCH, 1);
    Atomics.notify(ctrl, Ctrl.SIM_EPOCH);
  }

  /** Asks the robot to stop at its next host call and wakes it if parked. */
  requestStop(): void {
    Atomics.store(this.v.ctrl, Ctrl.STOP, 1);
    Atomics.add(this.v.ctrl, Ctrl.SIM_EPOCH, 1);
    Atomics.notify(this.v.ctrl, Ctrl.SIM_EPOCH);
  }
}

/** Main-thread helper: stop a robot through its shared buffer. */
export function requestRobotStop(sab: SharedArrayBuffer): void {
  new SabSimEndpoint(sab).requestStop();
}
