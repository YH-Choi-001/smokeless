import { type RobotChannel } from './channel';

export interface DirectSimulation {
  /** Current simulation time (µs). */
  simTimeUs(): number;
  /** Advance the simulation by one fixed step. */
  step(): void;
  readSensor(kind: number, index: number): number;
  writeActuator(kind: number, index: number, value: number): void;
}

/**
 * Single-threaded lockstep for headless tests: when the robot's clock runs ahead of the
 * simulation, the simulation is stepped right there inside the host call. Deterministic.
 * Throws `stop()`'s signal once `stopAtSimUs` is reached so tests can end a run.
 */
export class DirectChannel implements RobotChannel {
  private robotUs: number;
  private readonly startUs: number;
  readonly serial: number[] = [];

  constructor(
    private readonly sim: DirectSimulation,
    private readonly stopAtSimUs: number,
    private readonly onStop: () => never,
  ) {
    this.startUs = sim.simTimeUs();
    this.robotUs = this.startUs;
  }

  timeUs(): number {
    return this.robotUs - this.startUs;
  }

  advance(us: number): void {
    this.robotUs += us;
    while (this.sim.simTimeUs() < this.robotUs) {
      if (this.sim.simTimeUs() >= this.stopAtSimUs) this.onStop();
      this.sim.step();
    }
  }

  readSensor(kind: number, index: number): number {
    return this.sim.readSensor(kind, index);
  }

  writeActuator(kind: number, index: number, value: number): void {
    this.sim.writeActuator(kind, index, value);
  }

  serialWrite(bytes: Uint8Array): void {
    for (const b of bytes) this.serial.push(b);
  }

  serialText(): string {
    return new TextDecoder().decode(new Uint8Array(this.serial));
  }
}
