import { COSTS_US } from './costs';
import { ExitSignal, StopSignal, type RobotChannel } from './channel';
import { createWasiImports } from './wasi';

export type ProgramOutcome =
  { kind: 'stopped' } | { kind: 'exited'; code: number } | { kind: 'crashed'; message: string };

/**
 * Instantiates a compiled robot program against a channel and runs it (setup(), then loop()
 * forever). Returns when the program is stopped, exits or crashes. Blocks the calling thread
 * for the program's whole life, so call it from a worker (or a test).
 */
export function runRobotProgram(module: WebAssembly.Module, channel: RobotChannel): ProgramOutcome {
  let memory: WebAssembly.Memory | null = null;
  const mem = () => {
    if (!memory) throw new Error('robot program memory not ready');
    return memory;
  };
  const charge = (us: number) => channel.advance(us);

  const robot = {
    time_us: (): number => {
      charge(COSTS_US.timeQuery);
      return channel.timeUs();
    },
    advance: (us: number): void => {
      if (us > 0) charge(us);
    },
    sensor: (kind: number, index: number): number => {
      charge(COSTS_US.sensor[kind] ?? COSTS_US.unknown);
      return channel.readSensor(kind, index);
    },
    actuator: (kind: number, index: number, value: number): void => {
      channel.writeActuator(kind, index, value);
      charge(COSTS_US.actuator[kind] ?? COSTS_US.unknown);
    },
    serial_write: (ptr: number, len: number): void => {
      if (len <= 0) return;
      channel.serialWrite(new Uint8Array(mem().buffer, ptr, len).slice());
      charge(COSTS_US.serialPerByte * len);
    },
  };

  const instance = new WebAssembly.Instance(module, {
    robot,
    wasi_snapshot_preview1: createWasiImports(module, channel, mem),
  });
  memory = instance.exports.memory as WebAssembly.Memory;
  const start = instance.exports._start as (() => void) | undefined;
  if (!start) return { kind: 'crashed', message: 'program has no _start export' };

  try {
    start();
    return { kind: 'exited', code: 0 };
  } catch (err) {
    if (err instanceof StopSignal) return { kind: 'stopped' };
    if (err instanceof ExitSignal) return { kind: 'exited', code: err.code };
    return { kind: 'crashed', message: describeTrap(err) };
  }
}

function describeTrap(err: unknown): string {
  if (err instanceof WebAssembly.RuntimeError) {
    const m = err.message;
    if (/unreachable/.test(m)) return 'crashed: abort() or unreachable code reached';
    if (/out of bounds/.test(m))
      return 'crashed: invalid memory access (array index or pointer out of range)';
    if (/call stack|stack overflow/i.test(m)) return 'crashed: stack overflow (runaway recursion?)';
    if (/divide by zero/.test(m)) return 'crashed: integer division by zero';
    return `crashed: ${m}`;
  }
  if (err instanceof RangeError && /call stack/i.test(err.message)) {
    return 'crashed: stack overflow (runaway recursion?)';
  }
  return `crashed: ${err instanceof Error ? err.message : String(err)}`;
}
