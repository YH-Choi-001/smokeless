import { SnapshotIndex } from '@rcj/protocol';
import { REFEREE_PARAMS } from '@rcj/referee';
import { create } from 'zustand';
import { useReplay } from '../replay/player';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import { lackOfProgressCount, matchCues, refereeCue, type Cue } from './cues';
import { dropQueued, playWhistle, silence, speak, unlockAudio } from './sounds';

const SETTINGS_KEY = 'smokeless.refereeSounds';

interface SoundSettings {
  enabled: boolean;
  /** 0–1. */
  volume: number;
  setEnabled(enabled: boolean): void;
  setVolume(volume: number): void;
}

function loadSettings(): { enabled: boolean; volume: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<SoundSettings>;
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
      volume: typeof raw.volume === 'number' ? Math.min(1, Math.max(0, raw.volume)) : 0.8,
    };
  } catch {
    return { enabled: true, volume: 0.8 };
  }
}

/** Referee sound settings (a UI preference, kept in this browser). */
export const useSound = create<SoundSettings>()((set, get) => ({
  ...loadSettings(),
  setEnabled: (enabled) => {
    set({ enabled });
    if (!enabled) silence();
    save(get());
  },
  setVolume: (volume) => {
    set({ volume });
    save(get());
  },
}));

function save(s: SoundSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ enabled: s.enabled, volume: s.volume }));
  } catch {
    // Storage may be unavailable (private mode); the setting then lasts for the session.
  }
}

/** Cues as they are played, for the E2E tests (dev builds and VITE_E2E_HOOKS builds only). */
const hookLog: string[] | null =
  import.meta.env.DEV || import.meta.env.VITE_E2E_HOOKS === '1' ? [] : null;
if (hookLog) (window as unknown as { __rcjSounds: string[] }).__rcjSounds = hookLog;

function play(cue: Cue, tag?: string): void {
  const { enabled, volume } = useSound.getState();
  if (!enabled) return;
  hookLog?.push(cue.kind === 'whistle' ? `whistle:${cue.whistle}` : `speak:${cue.text}`);
  if (cue.kind === 'whistle') playWhistle(cue.whistle, volume);
  else speak(cue.text, volume, tag);
}

/** Referee decisions already announced (the UI log is a sliding window, so remember them). */
const announced = new Set<string>();
/** Decisions older than this when first seen are not announced (e.g. a log sent in full). */
const STALE_S = 1.5;

useAppStore.subscribe((s, prev) => {
  // Match mode only, and not while watching a replay.
  if (s.mode !== 'competition' || useReplay.getState().active) return;
  for (const cue of matchCues(prev.match, s.match)) play(cue);
  if (s.referee && s.referee !== prev.referee) {
    const now = simClient.latest?.[SnapshotIndex.simTime] ?? 0;
    for (const e of s.referee.log) {
      const key = `${e.t}|${e.kind}|${e.slot ?? ''}`;
      if (announced.has(key)) continue;
      announced.add(key);
      if (now - e.t > STALE_S) continue;
      const cue = refereeCue(e);
      if (cue) play(cue);
    }
  }
});

// The lack-of-progress count, in sim time (it pauses with the simulation). Checked on every
// snapshot (~60 Hz) against the due time the automatic referee reports (~10 Hz).
const COUNTDOWN = 'lackOfProgressCount';
let countdown: { dueAt: number; lastSaid: number } | null = null;

simClient.onSnapshot((snapshot) => {
  const app = useAppStore.getState();
  const dueAt =
    app.mode === 'competition' && !useReplay.getState().active
      ? (app.referee?.lackOfProgressDueAt ?? null)
      : null;
  if (dueAt === null || countdown?.dueAt !== dueAt) {
    // The stalemate ended or started again: stop any count still waiting to be said.
    if (countdown && countdown.lastSaid !== Infinity) dropQueued(COUNTDOWN);
    countdown = dueAt === null ? null : { dueAt, lastSaid: Infinity };
  }
  if (!countdown) return;
  const now = snapshot[SnapshotIndex.simTime]!;
  const count = REFEREE_PARAMS.lackOfProgress.countS[app.config.ruleSet];
  const say = lackOfProgressCount(countdown.dueAt, now, count, countdown.lastSaid);
  if (!say) return;
  countdown.lastSaid = say.n;
  play({ kind: 'speak', text: say.text }, COUNTDOWN);
});

// Audio may only start after a user gesture: any click on the page unlocks it.
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
