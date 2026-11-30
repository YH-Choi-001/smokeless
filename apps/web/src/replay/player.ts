import {
  SNAPSHOT_LENGTH,
  replayFrameCount,
  replayMatchAt,
  replayTime,
  sampleReplay,
  type ReplayHeader,
  type ReplayMatchInfo,
} from '@rcj/protocol';
import { create } from 'zustand';
import type { FrameSource } from '../sim/simClient';

export interface Replay {
  header: ReplayHeader;
  frames: Float32Array;
}

interface ReplayState {
  /** The renderer shows the replay instead of the live simulation. */
  active: boolean;
  playing: boolean;
  /** Playback position (sim time, s). */
  t: number;
  start: number;
  end: number;
  speed: number;
  header: ReplayHeader | null;
  /** The match as recorded at the current position (null: development mode). */
  match: ReplayMatchInfo | null;
  open(replay: Replay, opts?: { at?: number; play?: boolean }): void;
  close(): void;
  setPlaying(playing: boolean): void;
  seek(t: number): void;
  setSpeed(speed: number): void;
}

let frames: Float32Array = new Float32Array(0);
/** Exact playback position; the store's `t` follows it at ~15 Hz for the UI. */
let position = 0;

/** The replay as a frame source: one reused snapshot, sampled at the playback position. */
export const replayFrames: FrameSource = {
  latest: null,
  previous: null,
  latestAt: 0,
  interval: 1,
};
const buffer = new Float32Array(SNAPSHOT_LENGTH);

function render(t: number): ReplayMatchInfo | null {
  const i = sampleReplay(frames, t, buffer);
  replayFrames.latest = buffer;
  replayFrames.latestAt = performance.now();
  return replayMatchAt(frames, i);
}

/** The open replay (null: none). */
export function currentReplay(): Replay | null {
  const { header } = useReplay.getState();
  return header ? { header, frames } : null;
}

export const useReplay = create<ReplayState>()((set, get) => ({
  active: false,
  playing: false,
  t: 0,
  start: 0,
  end: 0,
  speed: 1,
  header: null,
  match: null,

  open: (replay, opts = {}) => {
    frames = replay.frames;
    const n = replayFrameCount(frames);
    if (n === 0) return;
    const start = replayTime(frames, 0);
    const end = replayTime(frames, n - 1);
    const t = Math.min(end, Math.max(start, opts.at ?? start));
    position = t;
    set({
      active: true,
      playing: opts.play ?? false,
      t,
      start,
      end,
      header: replay.header,
      match: render(t),
    });
    startLoop();
  },
  close: () => {
    frames = new Float32Array(0);
    replayFrames.latest = null;
    set({ active: false, playing: false, header: null, match: null });
  },
  setPlaying: (playing) => {
    const { end, start } = get();
    // Play from the start again once the end is reached.
    if (playing && position >= end) {
      position = start;
      set({ t: start, match: render(start) });
    }
    set({ playing });
  },
  seek: (t) => {
    const { start, end } = get();
    position = Math.min(end, Math.max(start, t));
    set({ t: position, match: render(position) });
  },
  setSpeed: (speed) => set({ speed }),
}));

// Playback loop: advances the position with wall-clock time × speed while active.
let looping = false;
function startLoop(): void {
  if (looping) return;
  looping = true;
  let last = performance.now();
  let lastUi = 0;
  const step = (now: number) => {
    const s = useReplay.getState();
    if (!s.active) {
      looping = false;
      return;
    }
    const dt = (now - last) / 1000;
    last = now;
    if (s.playing) {
      position = Math.min(s.end, position + dt * s.speed);
      const match = render(position);
      if (position >= s.end) useReplay.setState({ t: position, match, playing: false });
      else if (now - lastUi > 66) {
        lastUi = now;
        useReplay.setState({ t: position, match });
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
