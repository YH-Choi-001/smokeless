import {
  FIRMWARE_HEADERS,
  FIRMWARE_LIBRARY_SOURCES,
  FIRMWARE_SOURCES,
  FIRMWARE_VERSION,
} from '@rcj/firmware';
import { parseDiagnostics, type Diagnostic } from './diagnostics';
import { SKETCH_FILE, preprocessSketch } from './preprocess';

type Tree = { [name: string]: Tree | string | Uint8Array };
type RunClang = (
  args: string[],
  files?: Tree,
  options?: {
    stdout?: ((b: Uint8Array | null) => void) | null;
    stderr?: ((b: Uint8Array | null) => void) | null;
    fetchProgress?: (e: { totalLength: number; doneLength: number }) => void;
  },
) => Promise<Tree> | Tree | undefined;

export interface CompilerOptions {
  /** Toolchain download progress (first use only: ≈ 100 MB, then cached by the browser). */
  onLoadProgress?: (doneBytes: number, totalBytes: number) => void;
  loadClang?: () => Promise<RunClang>;
}

export interface CompileResult {
  ok: boolean;
  /** The robot program (WASI command module) when `ok`. */
  wasm?: Uint8Array;
  diagnostics: Diagnostic[];
  /** Raw compiler/linker output. */
  log: string;
  durationMs: number;
}

/** Prebuilt runtime objects: always linked (`core`) and linked on demand (`libraries`). */
interface RuntimeObjects {
  core: Record<string, Uint8Array>;
  libraries: Record<string, Uint8Array>;
}

const COMMON_FLAGS = [
  '--target=wasm32-wasip1',
  '-std=gnu++17',
  '-Os',
  '-fno-exceptions',
  '-fno-rtti',
  '-Ifirmware/include',
];

/**
 * Compiles student sketches to WebAssembly with Clang/LLD running as WebAssembly
 * (@yowasp/clang), in the browser or in Node. The firmware runtime is compiled once per
 * SketchCompiler and linked into every sketch.
 */
export class SketchCompiler {
  private runtimeObjects: Promise<RuntimeObjects> | null = null;
  private clang: Promise<RunClang> | null = null;

  private readonly loadClang: () => Promise<RunClang>;
  private readonly onLoadProgress: CompilerOptions['onLoadProgress'];

  constructor(options: CompilerOptions = {}) {
    this.loadClang = options.loadClang ?? defaultLoadClang;
    this.onLoadProgress = options.onLoadProgress;
  }

  static readonly cacheKeyPrefix = `fw${FIRMWARE_VERSION}`;

  /** Loads the toolchain and builds the runtime ahead of the first compile. */
  async warmUp(): Promise<void> {
    await this.runtime();
  }

  async compile(source: string): Promise<CompileResult> {
    const t0 = now();
    const { code } = preprocessSketch(source);
    let log = '';
    try {
      const { core, libraries } = await this.runtime();
      const runClang = await this.toolchain();
      const files: Tree = {
        firmware: { include: { ...FIRMWARE_HEADERS } },
        'sketch.cpp': code,
        [SKETCH_FILE]: source,
        ...core,
        ...libraries,
      };
      const out = await runCollecting(
        runClang,
        [
          'clang++',
          ...COMMON_FLAGS,
          '-Wall',
          '-Wno-unused-function',
          'sketch.cpp',
          ...Object.keys(core),
          // Archive semantics: a library object is linked only if the sketch needs it.
          '-Wl,--start-lib',
          ...Object.keys(libraries),
          '-Wl,--end-lib',
          // Stack at the bottom of memory: an overflow traps (out of bounds) instead of
          // silently corrupting globals. 64 KiB, comparable to the STM32's RAM budget.
          '-Wl,--stack-first',
          '-Wl,-z,stack-size=65536',
          '-o',
          'robot.wasm',
        ],
        files,
      );
      log = out.log;
      const wasm = out.tree?.['robot.wasm'];
      const diagnostics = parseDiagnostics(log);
      if (!(wasm instanceof Uint8Array)) {
        return {
          ok: false,
          diagnostics: ensureError(diagnostics, log),
          log,
          durationMs: now() - t0,
        };
      }
      return { ok: true, wasm, diagnostics, log, durationMs: now() - t0 };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log += `\n${msg}`;
      return {
        ok: false,
        diagnostics: ensureError(parseDiagnostics(log), log),
        log,
        durationMs: now() - t0,
      };
    }
  }

  private toolchain(): Promise<RunClang> {
    this.clang ??= this.loadClang();
    return this.clang;
  }

  private runtime(): Promise<RuntimeObjects> {
    this.runtimeObjects ??= (async () => {
      const runClang = await this.toolchain();
      const build = async (sources: Record<string, string>, prefix: string) => {
        const objects: Record<string, Uint8Array> = {};
        for (const [name, src] of Object.entries(sources)) {
          const obj = name.replace(/\.cpp$/, '.o');
          const out = await runCollecting(
            runClang,
            ['clang++', ...COMMON_FLAGS, '-c', name, '-o', obj],
            { firmware: { include: { ...FIRMWARE_HEADERS } }, [name]: src },
            this.onLoadProgress,
          );
          const bytes = out.tree?.[obj];
          if (!(bytes instanceof Uint8Array))
            throw new Error(`Runtime build failed (${name}):\n${out.log}`);
          objects[`${prefix}${obj}`] = bytes;
        }
        return objects;
      };
      return {
        core: await build(FIRMWARE_SOURCES, 'rt_'),
        libraries: await build(FIRMWARE_LIBRARY_SOURCES, 'lib_'),
      };
    })();
    this.runtimeObjects.catch(() => {
      this.runtimeObjects = null; // allow a retry
    });
    return this.runtimeObjects;
  }
}

async function runCollecting(
  runClang: RunClang,
  args: string[],
  files: Tree,
  onLoadProgress?: (done: number, total: number) => void,
): Promise<{ tree: Tree | undefined; log: string }> {
  const chunks: Uint8Array[] = [];
  const collect = (b: Uint8Array | null) => {
    if (b) chunks.push(b);
  };
  let tree: Tree | undefined;
  try {
    tree =
      (await runClang(args, files, {
        stdout: collect,
        stderr: collect,
        ...(onLoadProgress
          ? { fetchProgress: (e) => onLoadProgress(e.doneLength, e.totalLength) }
          : {}),
      })) ?? undefined;
  } catch (err) {
    // @yowasp's Exit error carries the exit code; output was already collected.
    if (!(err instanceof Error) || !('code' in err)) throw err;
  }
  const log = new TextDecoder().decode(concat(chunks));
  return { tree, log };
}

function ensureError(diagnostics: Diagnostic[], log: string): Diagnostic[] {
  if (diagnostics.some((d) => d.severity === 'error')) return diagnostics;
  return [...diagnostics, { severity: 'error', message: log.trim() || 'Compilation failed' }];
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

async function defaultLoadClang(): Promise<RunClang> {
  // `runClang` is exported by the bundle (and documented) but missing from its .d.ts.
  const mod = (await import('@yowasp/clang')) as unknown as { runClang: RunClang };
  return mod.runClang;
}
