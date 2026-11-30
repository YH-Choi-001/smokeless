import { replayFrames, useReplay } from '../replay/player';
import { simClient, type FrameSource } from './simClient';

/** What the renderer draws now: the replay while one is open, else the live simulation. */
export function frames(): FrameSource {
  return useReplay.getState().active ? replayFrames : simClient;
}
