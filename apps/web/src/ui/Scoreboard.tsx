import type { MatchState } from '@rcj/protocol';
import { useReplay } from '../replay/player';
import { useAppStore } from '../state/store';
import { PHASE_LABEL, TEAM_COLORS, displayClock } from './matchFormat';

/** Match scoreboard over the field (competition mode, or a match replay). */
export function Scoreboard() {
  const liveMatch = useAppStore((s) => s.match);
  const mode = useAppStore((s) => s.mode);
  const replaying = useReplay((s) => s.active);
  const replayMatch = useReplay((s) => s.match);
  const replayConfig = useReplay((s) => s.header?.matchConfig ?? null);
  let match: Pick<MatchState, 'phase' | 'half' | 'clockS' | 'breakS' | 'score' | 'config'> | null;
  if (replaying)
    match = replayMatch && replayConfig ? { ...replayMatch, config: replayConfig } : null;
  else match = mode === 'competition' ? liveMatch : null;
  if (!match) return null;
  const half = match.phase === 'halftime' ? 'Break' : match.half === 1 ? '1st half' : '2nd half';
  return (
    <div
      className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-lg bg-neutral-950/85 px-4 py-2 text-center shadow-xl backdrop-blur"
      aria-label="Scoreboard"
    >
      <div className="flex items-center gap-3 text-lg font-semibold tabular-nums">
        <span style={{ color: TEAM_COLORS.home }}>HOME</span>
        <span data-testid="score">
          {match.score.home} – {match.score.away}
        </span>
        <span style={{ color: TEAM_COLORS.away }}>AWAY</span>
      </div>
      <div className="text-xs text-neutral-300 tabular-nums">
        {replaying ? <span className="mr-1 font-semibold text-rose-400">REPLAY</span> : null}
        {PHASE_LABEL[match.phase]} · {half} ·{' '}
        <span data-testid="match-clock">{displayClock(match)}</span>
      </div>
    </div>
  );
}
