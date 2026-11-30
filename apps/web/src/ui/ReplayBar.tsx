import { currentReplay, useReplay } from '../replay/player';
import { downloadReplay } from '../storage/matchRecords';
import { formatClock } from './matchFormat';

const SPEEDS = [0.25, 0.5, 1, 2, 4];

/** Playback controls over the field while a replay is open. */
export function ReplayBar() {
  const r = useReplay();
  if (!r.active || !r.header) return null;
  const { start, end, t } = r;
  const span = Math.max(1e-6, end - start);
  const markers = r.header.markers;
  const prev = [...markers].reverse().find((m) => m.t < t - 2.5);
  const next = markers.find((m) => m.t > t + 0.5);
  // Jump to just before an event, so it can be seen coming.
  const jump = (mt: number) => r.seek(mt - 2);

  return (
    <div
      className="absolute bottom-3 left-1/2 w-[min(42rem,calc(100%-22rem))] -translate-x-1/2 space-y-1 rounded-lg bg-neutral-950/90 p-2 text-xs shadow-xl backdrop-blur"
      aria-label="Replay"
      role="region"
    >
      <div className="flex items-center gap-2">
        <span className="font-semibold text-rose-400">REPLAY</span>
        <span className="truncate text-neutral-300" title={r.header.title}>
          {r.header.title}
        </span>
        <span className="ml-auto tabular-nums text-neutral-400" data-testid="replay-time">
          {formatClock(t - start)} / {formatClock(end - start)}
        </span>
      </div>
      <div className="relative">
        <input
          type="range"
          className="w-full"
          min={start}
          max={end}
          step={0.01}
          value={t}
          onChange={(e) => r.seek(Number(e.target.value))}
          aria-label="Replay position"
        />
        {/* Referee decisions and goals along the timeline. */}
        <div className="pointer-events-none absolute inset-x-0 -top-1 h-2">
          {markers.map((m, i) => (
            <button
              key={i}
              className={`pointer-events-auto absolute h-2 w-1 -translate-x-1/2 rounded-sm ${m.kind === 'goal' ? 'bg-amber-400' : 'bg-sky-400'}`}
              style={{ left: `${((m.t - start) / span) * 100}%` }}
              title={`${formatClock(m.t - start)} ${m.label}`}
              aria-label={`Jump to ${m.label}`}
              onClick={() => jump(m.t)}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <BarButton
          onClick={() => prev && jump(prev.t)}
          disabled={!prev}
          title={prev ? `Previous: ${prev.label}` : 'No earlier event'}
        >
          ⏮
        </BarButton>
        <BarButton onClick={() => r.seek(t - 5)} title="Back 5 s">
          −5 s
        </BarButton>
        <BarButton onClick={() => r.setPlaying(!r.playing)} title={r.playing ? 'Pause' : 'Play'}>
          {r.playing ? 'Pause' : 'Play'}
        </BarButton>
        <BarButton onClick={() => r.seek(t + 5)} title="Forward 5 s">
          +5 s
        </BarButton>
        <BarButton
          onClick={() => next && jump(next.t)}
          disabled={!next}
          title={next ? `Next: ${next.label}` : 'No later event'}
        >
          ⏭
        </BarButton>
        <select
          className="rounded bg-neutral-800 px-1 py-0.5"
          value={r.speed}
          onChange={(e) => r.setSpeed(Number(e.target.value))}
          aria-label="Replay speed"
        >
          {SPEEDS.map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <span className="ml-auto" />
        <BarButton
          onClick={() => {
            const replay = currentReplay();
            if (replay) downloadReplay(replay);
          }}
          title="Download this replay as a file"
        >
          Save ⤓
        </BarButton>
        <BarButton onClick={r.close} title="Back to the live simulation">
          Exit replay
        </BarButton>
      </div>
    </div>
  );
}

function BarButton(props: {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      className="rounded bg-neutral-700 px-2 py-0.5 hover:bg-neutral-600 disabled:opacity-40"
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
    >
      {props.children}
    </button>
  );
}
