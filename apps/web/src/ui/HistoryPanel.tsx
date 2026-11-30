import { matchFormat } from '@rcj/protocol';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { openReplayFile } from '../replay/files';
import { useReplay } from '../replay/player';
import { storage } from '../storage/localStorage';
import { downloadMatchRecord, downloadReplay } from '../storage/matchRecords';
import type { StoredMatch } from '../storage/storage';
import { useAppStore } from '../state/store';

export const useHistory = create<{ open: boolean; setOpen(open: boolean): void }>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

/** Saved matches (records and replays), newest first, plus opening a replay file. */
export function HistoryPanel() {
  const open = useHistory((s) => s.open);
  const setOpen = useHistory((s) => s.setOpen);
  const [matches, setMatches] = useState<StoredMatch[] | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = () => void storage.listMatches().then(setMatches);
  useEffect(() => {
    if (open) {
      setError('');
      reload();
    }
  }, [open]);
  if (!open) return null;

  const watch = async (id: number) => {
    const replay = await storage.getReplay(id);
    if (!replay) return;
    useAppStore.getState().setRunning(false);
    useReplay.getState().open(replay);
    setOpen(false);
  };
  const download = async (id: number) => {
    const replay = await storage.getReplay(id);
    if (replay) downloadReplay(replay);
  };

  return (
    <div
      className="absolute inset-0 z-10 flex items-center justify-center bg-black/50"
      onClick={() => setOpen(false)}
    >
      <div
        className="max-h-[80%] w-[36rem] space-y-3 overflow-y-auto rounded-lg bg-neutral-950 p-4 text-sm shadow-2xl"
        role="dialog"
        aria-label="Match history"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center gap-2">
          <h2 className="text-base font-semibold">Match history</h2>
          <span className="text-xs text-neutral-400">saved in this browser</span>
          <button
            className="ml-auto rounded bg-neutral-700 px-2 py-1 hover:bg-neutral-600"
            onClick={() => fileInput.current?.click()}
          >
            Open replay file…
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="Open replay file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              openReplayFile(file).then(
                () => setOpen(false),
                (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
              );
            }}
          />
          <button
            className="rounded px-2 py-1 text-neutral-400 hover:bg-neutral-800"
            onClick={() => setOpen(false)}
            aria-label="Close"
          >
            ✕
          </button>
        </header>
        {error ? <p className="text-xs text-red-400">{error}</p> : null}
        {matches === null ? (
          <p className="text-neutral-400">Loading…</p>
        ) : matches.length === 0 ? (
          <p className="text-neutral-400">
            No matches yet. Finished matches are saved here with their replay.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-800">
            {matches.map(({ id, record, hasReplay }) => (
              <li key={id} className="flex items-center gap-2 py-2" aria-label={`Match ${id}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold tabular-nums">
                    Home {record.result.home} – {record.result.away} Away
                    <span className="ml-2 text-xs font-normal text-neutral-400">
                      {matchFormat(record.matchConfig).label}
                    </span>
                  </div>
                  <div className="text-xs text-neutral-400">
                    {new Date(record.finishedAt).toLocaleString()} · {record.simConfig.ruleSet}{' '}
                    rules on the {record.simConfig.fieldEdition} field ·{' '}
                    {record.refereeMode === 'auto' ? 'automatic' : 'human'} referee ·{' '}
                    {record.log.length} decisions
                  </div>
                </div>
                {hasReplay ? (
                  <>
                    <SmallButton onClick={() => void watch(id)}>▶ Watch</SmallButton>
                    <SmallButton onClick={() => void download(id)} title="Download the replay">
                      Replay ⤓
                    </SmallButton>
                  </>
                ) : null}
                <SmallButton
                  onClick={() => downloadMatchRecord(record)}
                  title="Download the match record"
                >
                  Record ⤓
                </SmallButton>
                <SmallButton
                  onClick={() => {
                    if (confirm('Delete this match and its replay?'))
                      void storage.deleteMatch(id).then(reload);
                  }}
                  title="Delete"
                >
                  ✕
                </SmallButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SmallButton(props: { onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      className="shrink-0 rounded bg-neutral-700 px-2 py-1 text-xs hover:bg-neutral-600"
      onClick={props.onClick}
      title={props.title}
    >
      {props.children}
    </button>
  );
}
