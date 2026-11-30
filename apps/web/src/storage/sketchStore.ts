import Dexie, { type Table } from 'dexie';

/**
 * Persistence behind an interface (CLAUDE.md §2.1): today IndexedDB in the browser; a future
 * server-backed store can implement the same interface.
 */
export interface SketchStore {
  load(slot: number): Promise<string | null>;
  save(slot: number, source: string): Promise<void>;
}

interface SketchRow {
  slot: number;
  source: string;
  updatedAt: number;
}

class RcjDatabase extends Dexie {
  sketches!: Table<SketchRow, number>;
  /** Finished match records (apps/web/src/storage/matchRecords.ts). */
  matches!: Table<object & { id?: number }, number>;
  constructor() {
    super('rcj-sim');
    this.version(1).stores({ sketches: 'slot' });
    this.version(2).stores({ sketches: 'slot', matches: '++id' });
  }
}

export const rcjDb = new RcjDatabase();

class LocalSketchStore implements SketchStore {
  private readonly db = rcjDb;
  async load(slot: number): Promise<string | null> {
    return (await this.db.sketches.get(slot))?.source ?? null;
  }
  async save(slot: number, source: string): Promise<void> {
    await this.db.sketches.put({ slot, source, updatedAt: Date.now() });
  }
}

export const sketchStore: SketchStore = new LocalSketchStore();
