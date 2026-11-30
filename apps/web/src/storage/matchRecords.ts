import { ROBOT_SLOTS, type MatchState, type RefereeSnapshot } from '@rcj/protocol';
import { finalScore } from '@rcj/referee';
import { useProgramStore } from '../programs/programStore';
import { onMatchFinished, useAppStore } from '../state/store';
import { rcjDb } from './sketchStore';

/**
 * Self-contained, versioned match record (CLAUDE.md §2, principle 7; §2.1): enough to identify
 * and replay the match, ready to upload to a future records server unchanged.
 */
export interface MatchRecord {
  schemaVersion: 1;
  finishedAt: string;
  simConfig: ReturnType<typeof useAppStore.getState>['config'];
  matchConfig: MatchState['config'];
  refereeMode: RefereeSnapshot['mode'];
  score: MatchState['score'];
  /** Score for the result (2026 rules trim it to a 10-goal difference). */
  result: MatchState['score'];
  endReason?: string;
  /** SHA-256 of each team robot's compiled sketch. */
  sketches: { slot: number; team: string; sha256: string | null }[];
  log: RefereeSnapshot['log'];
}

let lastRecord: MatchRecord | null = null;

export function lastMatchRecord(): MatchRecord | null {
  return lastRecord;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function buildRecord(match: MatchState, referee: RefereeSnapshot): Promise<MatchRecord> {
  const { config } = useAppStore.getState();
  const { slots } = useProgramStore.getState();
  const sketches = [];
  for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
    const team = match.config.teams[slot];
    if (!team) continue;
    const src = slots[slot]!.compiledSource;
    sketches.push({ slot, team, sha256: src === null ? null : await sha256(src) });
  }
  return {
    schemaVersion: 1,
    finishedAt: new Date().toISOString(),
    simConfig: config,
    matchConfig: match.config,
    refereeMode: referee.mode,
    score: match.score,
    result: finalScore(match, config.ruleSet),
    ...(match.endReason ? { endReason: match.endReason } : {}),
    sketches,
    log: referee.log,
  };
}

/** Saves the record locally (IndexedDB) and offers it as a JSON download. */
export function downloadMatchRecord(record: MatchRecord): void {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `match-${record.finishedAt.replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

onMatchFinished((match, referee) => {
  void buildRecord(match, referee).then(async (record) => {
    lastRecord = record;
    await rcjDb.matches.add({ ...record });
    useAppStore.setState({ matchNotice: 'Match record saved' });
  });
});
