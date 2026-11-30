import { createRobotSab, requestRobotStop, type ProgramOutcome } from '@rcj/robot-runtime';
import { simClient } from '../sim/simClient';
import type { FromRobotMessage, ToRobotMessage } from './robot.worker';

export interface RuntimeListener {
  started(slot: number): void;
  serial(slot: number, bytes: Uint8Array): void;
  ended(slot: number, outcome: ProgramOutcome): void;
}

interface Running {
  worker: Worker;
  sab: SharedArrayBuffer;
  module: WebAssembly.Module;
}

/**
 * Owns the robot-program workers. Each running program gets its own worker and shared buffer;
 * the sim worker is told to drive that robot slot in lockstep with it.
 */
class ProgramRuntime {
  private readonly running = new Map<number, Running>();
  /** Last successfully compiled program per slot (kept after it stops). */
  private readonly modules = new Map<number, WebAssembly.Module>();
  private listener: RuntimeListener | null = null;

  setListener(listener: RuntimeListener): void {
    this.listener = listener;
  }

  isRunning(slot: number): boolean {
    return this.running.has(slot);
  }

  async start(slot: number, wasm: Uint8Array): Promise<void> {
    await this.load(slot, wasm);
    this.runLast(slot);
  }

  /** Keeps a compiled program for the slot without starting it. */
  async load(slot: number, wasm: Uint8Array): Promise<void> {
    this.modules.set(slot, await WebAssembly.compile(wasm as BufferSource));
  }

  hasProgram(slot: number): boolean {
    return this.modules.has(slot);
  }

  /** (Re)starts the slot's last compiled program from setup(), e.g. on the referee's whistle. */
  runLast(slot: number): void {
    const module = this.modules.get(slot);
    if (module) this.launch(slot, module);
  }

  stop(slot: number): void {
    const r = this.running.get(slot);
    if (!r) return;
    this.running.delete(slot);
    requestRobotStop(r.sab);
    simClient.send({ type: 'detachProgram', slot });
    // A program stuck in a loop without host calls never sees the stop flag.
    setTimeout(() => r.worker.terminate(), 500);
  }

  stopAll(): void {
    for (const slot of [...this.running.keys()]) this.stop(slot);
  }

  /** After the world is re-created (time restarts at 0), restart every running program. */
  restartAll(): void {
    for (const [slot, r] of [...this.running]) {
      this.stop(slot);
      this.launch(slot, r.module);
    }
  }

  private launch(slot: number, module: WebAssembly.Module): void {
    this.stop(slot);
    const sab = createRobotSab();
    simClient.send({ type: 'attachProgram', slot, sab });
    const worker = new Worker(new URL('./robot.worker.ts', import.meta.url), { type: 'module' });
    const entry: Running = { worker, sab, module };
    worker.onmessage = (e: MessageEvent<FromRobotMessage>) => {
      const msg = e.data;
      if (msg.type === 'serial') this.listener?.serial(slot, msg.bytes);
      else {
        if (this.running.get(slot) === entry) {
          this.running.delete(slot);
          simClient.send({ type: 'detachProgram', slot });
        }
        this.listener?.ended(slot, msg.outcome);
        worker.terminate();
      }
    };
    worker.onerror = (e) => {
      this.listener?.ended(slot, { kind: 'crashed', message: e.message });
    };
    this.running.set(slot, entry);
    worker.postMessage({ type: 'run', module, sab } satisfies ToRobotMessage);
    this.listener?.started(slot);
  }
}

export const programRuntime = new ProgramRuntime();
