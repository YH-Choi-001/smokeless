import { MatchRecordSchema, type MatchRecord } from '@rcj/protocol';
import Dexie, { type Table } from 'dexie';
import type { Storage, StoredMatch, StoredReplay } from './storage';

interface SketchRow {
  slot: number;
  source: string;
  updatedAt: number;
}

type MatchRow = MatchRecord & { id?: number };

interface ReplayRow extends StoredReplay {
  matchId: number;
}

class RcjDatabase extends Dexie {
  sketches!: Table<SketchRow, number>;
  matches!: Table<MatchRow, number>;
  replays!: Table<ReplayRow, number>;
  constructor() {
    super('rcj-sim');
    this.version(1).stores({ sketches: 'slot' });
    this.version(2).stores({ sketches: 'slot', matches: '++id' });
    this.version(3).stores({ sketches: 'slot', matches: '++id', replays: 'matchId' });
  }
}

/** IndexedDB storage (Dexie): the only implementation for now (CLAUDE.md R10). */
class LocalStorage implements Storage {
  private readonly db = new RcjDatabase();

  async loadSketch(slot: number): Promise<string | null> {
    return (await this.db.sketches.get(slot))?.source ?? null;
  }

  async saveSketch(slot: number, source: string): Promise<void> {
    await this.db.sketches.put({ slot, source, updatedAt: Date.now() });
  }

  async addMatch(record: MatchRecord, replay: StoredReplay | null): Promise<number> {
    return this.db.transaction('rw', this.db.matches, this.db.replays, async () => {
      const id = await this.db.matches.add({ ...record });
      if (replay) await this.db.replays.put({ matchId: id, ...replay });
      return id;
    });
  }

  async listMatches(): Promise<StoredMatch[]> {
    const rows = await this.db.matches.reverse().toArray();
    const withReplay = new Set(await this.db.replays.toCollection().primaryKeys());
    const out: StoredMatch[] = [];
    for (const { id, ...rest } of rows) {
      // Skip rows written by an older, incompatible build rather than failing the list.
      const parsed = MatchRecordSchema.safeParse(rest);
      if (id !== undefined && parsed.success)
        out.push({ id, record: parsed.data, hasReplay: withReplay.has(id) });
    }
    return out;
  }

  async getReplay(matchId: number): Promise<StoredReplay | null> {
    const row = await this.db.replays.get(matchId);
    return row ? { header: row.header, frames: row.frames } : null;
  }

  async deleteMatch(matchId: number): Promise<void> {
    await this.db.transaction('rw', this.db.matches, this.db.replays, async () => {
      await this.db.matches.delete(matchId);
      await this.db.replays.delete(matchId);
    });
  }
}

export const storage: Storage = new LocalStorage();
