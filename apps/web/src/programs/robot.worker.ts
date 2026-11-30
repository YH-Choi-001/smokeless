import { SabRobotChannel, runRobotProgram, type ProgramOutcome } from '@rcj/robot-runtime';

/** Runs one robot program (blocks this worker for the program's lifetime). */

export type ToRobotMessage = { type: 'run'; module: WebAssembly.Module; sab: SharedArrayBuffer };
export type FromRobotMessage =
  { type: 'serial'; bytes: Uint8Array } | { type: 'ended'; outcome: ProgramOutcome };

interface WorkerScope {
  postMessage(message: FromRobotMessage, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToRobotMessage>) => void) | null;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
  const { module, sab } = e.data;
  const channel = new SabRobotChannel(sab, (bytes) =>
    scope.postMessage({ type: 'serial', bytes }, [bytes.buffer as ArrayBuffer]),
  );
  channel.start();
  let outcome: ProgramOutcome;
  try {
    outcome = runRobotProgram(module, channel);
  } catch (err) {
    outcome = { kind: 'crashed', message: err instanceof Error ? err.message : String(err) };
  }
  channel.finish();
  scope.postMessage({ type: 'ended', outcome });
};
