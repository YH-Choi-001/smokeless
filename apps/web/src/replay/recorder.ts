import {
  REPLAY_STRIDE,
  ReplayRecorder,
  SnapshotIndex,
  replayFrameCount,
  replayMatchInfo,
  replayTime,
  type RefereeLogEntry,
  type ReplayMarker,
} from '@rcj/protocol';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import type { Replay } from './player';

/**
 * Flight recorder: keeps the last 30 minutes of sim time (≈ 9 MB) at up to 30 frames per second,
 * whatever the mode, plus the referee's decisions as markers.
 */
export const recorder = new ReplayRecorder();

let markers: ReplayMarker[] = [];
const seen = new Set<string>();
/** Sim time when the current match left setup (its replay starts here). */
let matchStartT: number | null = null;

function clear(): void {
  recorder.reset();
  markers = [];
  seen.clear();
  matchStartT = null;
}

simClient.onReady(clear);
simClient.onSnapshot((snapshot) => {
  recorder.record(snapshot, replayMatchInfo(useAppStore.getState().match));
});

const KIND_LABEL: Partial<Record<RefereeLogEntry['kind'], string>> = {
  goal: 'Goal',
  outOfBounds: 'out of bounds',
  pushedOut: 'pushed out',
  damaged: 'damaged',
  returned: 'returned',
  pushing: 'Pushing',
  multipleDefense: 'multiple defence',
  lackOfProgress: 'Lack of progress',
  outOfReach: 'Ball out of reach',
  neutralKickoff: 'Neutral kick-off',
};

function markerLabel(e: RefereeLogEntry): string {
  const what = KIND_LABEL[e.kind] ?? e.kind;
  if (e.kind === 'goal') return `Goal ${e.team ?? ''}`.trim();
  return e.slot !== undefined ? `R${e.slot + 1} ${what}` : what;
}

useAppStore.subscribe((s, prev) => {
  // Match boundaries.
  const phase = s.match?.phase ?? null;
  const prevPhase = prev.match?.phase ?? null;
  if ((phase === null || phase === 'setup') && prevPhase !== null && prevPhase !== 'setup') {
    matchStartT = null;
  }
  if (phase !== null && phase !== 'setup' && (prevPhase === null || prevPhase === 'setup')) {
    matchStartT = simClient.latest?.[SnapshotIndex.simTime] ?? 0;
  }
  // Referee decisions become markers (the UI log is a sliding window, so merge).
  if (s.referee && s.referee !== prev.referee) {
    for (const e of s.referee.log) {
      const key = `${e.t}|${e.kind}|${e.slot ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      markers.push({ t: e.t, kind: e.kind, label: markerLabel(e) });
    }
  }
});

function build(fromT: number, title: string): Replay | null {
  const frames = recorder.toArray(fromT);
  const n = replayFrameCount(frames);
  if (n < 2) return null;
  const start = replayTime(frames, 0);
  const end = replayTime(frames, n - 1);
  const { config, mode, matchConfig } = useAppStore.getState();
  return {
    header: {
      kind: 'rcj-replay',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      title,
      simConfig: config,
      matchConfig: mode === 'competition' ? matchConfig : null,
      stride: REPLAY_STRIDE,
      frameCount: n,
      markers: markers.filter((m) => m.t >= start && m.t <= end),
    },
    frames,
  };
}

/** Everything recorded since the world was built (up to 30 minutes). */
export function sessionReplay(): Replay | null {
  return build(-Infinity, 'Session replay');
}

/** The current match from its first kick-off (null outside a match). */
export function matchReplay(title: string): Replay | null {
  return matchStartT === null ? null : build(matchStartT, title);
}

export function canReplay(): boolean {
  return recorder.frameCount >= 2;
}
