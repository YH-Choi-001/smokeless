// First: lets the compiler fetch assets the build split into parts (static-host size limits).
import './splitFetch';
import { SketchCompiler, type CompileResult } from '@rcj/compiler';

/** Compiles sketches off the main thread with Clang/LLD running as WebAssembly. */

export type ToCompilerMessage =
  { type: 'warmUp' } | { type: 'compile'; id: number; source: string };
export type FromCompilerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'ready' }
  | { type: 'result'; id: number; result: CompileResult };

interface WorkerScope {
  postMessage(message: FromCompilerMessage, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToCompilerMessage>) => void) | null;
}
const scope = self as unknown as WorkerScope;

let lastProgress = 0;
const compiler = new SketchCompiler({
  onLoadProgress: (done, total) => {
    const now = performance.now();
    if (now - lastProgress < 100 && done < total) return;
    lastProgress = now;
    scope.postMessage({ type: 'progress', done, total });
  },
});

let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  const msg = e.data;
  queue = queue.then(async () => {
    if (msg.type === 'warmUp') {
      await compiler.warmUp().catch(() => undefined);
      scope.postMessage({ type: 'ready' });
      return;
    }
    const result = await compiler.compile(msg.source);
    scope.postMessage(
      { type: 'result', id: msg.id, result },
      result.wasm ? [result.wasm.buffer as ArrayBuffer] : [],
    );
  });
};
