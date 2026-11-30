import {
  ROBOT_SLOTS,
  encodeReplayFile,
  type MatchRecord,
  type MatchState,
  type RefereeSnapshot,
} from '@rcj/protocol';
import { finalScore } from '@rcj/referee';
import { useProgramStore } from '../programs/programStore';
import type { Replay } from '../replay/player';
import { matchReplay } from '../replay/recorder';
import { onMatchFinished, useAppStore } from '../state/store';
import { storage } from './localStorage';

let lastRecord: MatchRecord | null = null;

export function lastMatchRecord(): MatchRecord | null {
  return lastRecord;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Self-contained, versioned match record (CLAUDE.md §2 principle 7, §2.1; schema in
 * @rcj/protocol): enough to identify the match, ready to upload to a future records server.
 */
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

/** Offers a value as a JSON file download. */
export function downloadJson(value: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(value, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const stamp = (iso: string) => iso.replace(/[:.]/g, '-');

export function downloadMatchRecord(record: MatchRecord): void {
  downloadJson(record, `match-${stamp(record.finishedAt)}.json`);
}

export function downloadReplay(replay: Replay): void {
  downloadJson(
    encodeReplayFile(replay.header, replay.frames),
    `replay-${stamp(replay.header.createdAt)}.json`,
  );
}

export function matchTitle(record: MatchRecord): string {
  const { score } = record;
  return `${record.simConfig.ruleSet} rules · home ${score.home} – ${score.away} away`;
}

onMatchFinished((match, referee) => {
  void buildRecord(match, referee).then(async (record) => {
    lastRecord = record;
    const replay = matchReplay(matchTitle(record));
    await storage.addMatch(record, replay);
    useAppStore.setState({
      matchNotice: replay ? 'Match record and replay saved' : 'Match record saved',
    });
  });
});
