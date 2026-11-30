import type { CompileResult } from '@rcj/compiler';
import type { FromCompilerMessage, ToCompilerMessage } from './compiler.worker';

type ProgressListener = (done: number, total: number) => void;

/** Lazily starts the compiler worker on first use. */
class CompilerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, (r: CompileResult) => void>();
  private readonly progressListeners = new Set<ProgressListener>();
  ready = false;

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./compiler.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromCompilerMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') for (const l of this.progressListeners) l(msg.done, msg.total);
      else if (msg.type === 'ready') this.ready = true;
      else {
        this.ready = true;
        this.pending.get(msg.id)?.(msg.result);
        this.pending.delete(msg.id);
      }
    };
    this.worker = w;
    return w;
  }

  /** Starts downloading the toolchain and building the runtime in the background. */
  warmUp(): void {
    this.ensure().postMessage({ type: 'warmUp' } satisfies ToCompilerMessage);
  }

  compile(source: string): Promise<CompileResult> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ensure().postMessage({ type: 'compile', id, source } satisfies ToCompilerMessage);
    });
  }

  onProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }
}

export const compilerClient = new CompilerClient();
