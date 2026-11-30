import { ExitSignal, type RobotChannel } from './channel';

const ERRNO_SUCCESS = 0;
const ERRNO_BADF = 8;
const ERRNO_NOSYS = 52;

/**
 * Minimal WASI preview1 for robot programs: stdout/stderr go to the robot's serial console,
 * clocks read virtual time, randomness is deterministic, and everything else is ENOSYS.
 * Only the functions a module actually imports are provided.
 */
export function createWasiImports(
  module: WebAssembly.Module,
  channel: RobotChannel,
  memory: () => WebAssembly.Memory,
): Record<string, (...args: number[]) => number | void> {
  let rng = 0x9e3779b9;
  const impl: Record<string, (...args: never[]) => number | void> = {
    fd_write: (fd: number, iovs: number, iovsLen: number, nwritten: number) => {
      if (fd !== 1 && fd !== 2) return ERRNO_BADF;
      const view = new DataView(memory().buffer);
      let total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = view.getUint32(iovs + i * 8, true);
        const len = view.getUint32(iovs + i * 8 + 4, true);
        channel.serialWrite(new Uint8Array(memory().buffer, ptr, len).slice());
        total += len;
      }
      view.setUint32(nwritten, total, true);
      return ERRNO_SUCCESS;
    },
    proc_exit: (code: number) => {
      throw new ExitSignal(code);
    },
    args_sizes_get: (argc: number, argvBufSize: number) => {
      const view = new DataView(memory().buffer);
      view.setUint32(argc, 0, true);
      view.setUint32(argvBufSize, 0, true);
      return ERRNO_SUCCESS;
    },
    args_get: () => ERRNO_SUCCESS,
    environ_sizes_get: (count: number, bufSize: number) => {
      const view = new DataView(memory().buffer);
      view.setUint32(count, 0, true);
      view.setUint32(bufSize, 0, true);
      return ERRNO_SUCCESS;
    },
    environ_get: () => ERRNO_SUCCESS,
    clock_time_get: (_id: number, _precision: bigint, out: number) => {
      const ns = BigInt(Math.floor(channel.timeUs())) * 1000n;
      new DataView(memory().buffer).setBigUint64(out, ns, true);
      return ERRNO_SUCCESS;
    },
    random_get: (buf: number, len: number) => {
      const bytes = new Uint8Array(memory().buffer, buf, len);
      for (let i = 0; i < len; i++) {
        rng ^= rng << 13;
        rng ^= rng >>> 17;
        rng ^= rng << 5;
        bytes[i] = rng & 0xff;
      }
      return ERRNO_SUCCESS;
    },
    sched_yield: () => {
      channel.advance(1);
      return ERRNO_SUCCESS;
    },
  };
  const out: Record<string, (...args: number[]) => number | void> = {};
  for (const imp of WebAssembly.Module.imports(module)) {
    if (imp.module !== 'wasi_snapshot_preview1' || imp.kind !== 'function') continue;
    out[imp.name] =
      (impl[imp.name] as ((...args: number[]) => number | void) | undefined) ?? (() => ERRNO_NOSYS);
  }
  return out;
}
