import type { MatchRecord, ReplayHeader } from '@rcj/protocol';

/** A replay kept with a match record: the header and the raw frames. */
export interface StoredReplay {
  header: ReplayHeader;
  frames: Float32Array;
}

export interface StoredMatch {
  id: number;
  record: MatchRecord;
  hasReplay: boolean;
}

/**
 * Persistence behind one interface (CLAUDE.md §2.1). Today the only implementation is local
 * (IndexedDB, `localStorage.ts`); a future `RemoteStorage` for a records server implements the
 * same interface in apps/web only.
 */
export interface Storage {
  loadSketch(slot: number): Promise<string | null>;
  saveSketch(slot: number, source: string): Promise<void>;
  /** Saves a finished match (and its replay, if any); returns its id. */
  addMatch(record: MatchRecord, replay: StoredReplay | null): Promise<number>;
  /** Saved matches, newest first. */
  listMatches(): Promise<StoredMatch[]>;
  getReplay(matchId: number): Promise<StoredReplay | null>;
  deleteMatch(matchId: number): Promise<void>;
}
