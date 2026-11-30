import { decodeReplayFile } from '@rcj/protocol';
import { useAppStore } from '../state/store';
import { useReplay } from './player';

/** Opens a downloaded replay file. Throws a readable error if it is not one. */
export async function openReplayFile(file: File): Promise<void> {
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not a JSON file`);
  }
  let replay;
  try {
    replay = decodeReplayFile(json);
  } catch (e) {
    throw new Error(
      `${file.name} is not a replay file${e instanceof Error && e.message.startsWith('Replay') ? `: ${e.message}` : ''}`,
      { cause: e },
    );
  }
  useAppStore.getState().setRunning(false);
  useReplay.getState().open(replay);
}
