import { SnapshotIndex, type Penalty, type RefereeLogEntry } from '@rcj/protocol';
import { useEffect, useState } from 'react';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import { Button } from './ControlPanel';
import { TEAM_COLORS, formatClock } from './matchFormat';

const KIND_LABEL: Record<RefereeLogEntry['kind'], string> = {
  goal: 'Goal',
  outOfBounds: 'Out of bounds',
  pushedOut: 'Pushed out',
  damaged: 'Damaged',
  returned: 'Returned',
  pushing: 'Pushing',
  multipleDefense: 'Multiple defence',
  lackOfProgress: 'Lack of progress',
  outOfReach: 'Out of reach',
  goalEntry: 'Entered goal',
  neutralKickoff: 'Neutral kick-off',
  penaltiesCleared: 'Penalties cleared',
  ballPlaced: 'Ball placed',
  robotPlaced: 'Robot placed',
};

/** Penalties (with countdowns), the human referee's calls and the decision log. */
export function RefereePanel() {
  const match = useAppStore((s) => s.match);
  const referee = useAppStore((s) => s.referee);
  const mode = useAppStore((s) => s.refereeMode);
  const teams = useAppStore((s) => s.matchConfig.teams);
  const { refereeCall } = useAppStore.getState();
  const simTime = useSimTime();
  if (!match || match.phase === 'setup' || !referee) return null;
  const live = match.phase === 'playing' || match.phase === 'kickoff';
  const penalised = new Set(referee.penalties.map((p) => p.slot));
  const human = mode === 'human';

  return (
    <div className="space-y-2" aria-label="Referee">
      {referee.penalties.length > 0 && (
        <ul className="space-y-1 text-xs" aria-label="Penalties">
          {referee.penalties.map((p) => (
            <PenaltyRow key={p.slot} p={p} simTime={simTime} team={teams[p.slot]} human={human} />
          ))}
        </ul>
      )}

      {human && live && (
        <div className="space-y-1 text-xs">
          <div className="grid grid-cols-[2rem_1fr] items-center gap-1">
            {teams.map((team, slot) =>
              team && !penalised.has(slot) ? <RobotCalls key={slot} slot={slot} /> : null,
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            <Button onClick={() => refereeCall({ kind: 'lackOfProgress' })}>
              Lack of progress
            </Button>
            <Button onClick={() => refereeCall({ kind: 'pushing' })}>Pushing</Button>
            <Button onClick={() => refereeCall({ kind: 'neutralKickoff' })}>
              Neutral kick-off
            </Button>
          </div>
          <p className="text-neutral-500">
            Double-click: move the ball · Shift + double-click: move the selected robot
          </p>
        </div>
      )}

      <RefereeLog log={referee.log} />
    </div>
  );
}

function RobotCalls({ slot }: { slot: number }) {
  const { refereeCall } = useAppStore.getState();
  const call = (kind: 'outOfBounds' | 'damaged' | 'pushedOut' | 'multipleDefense') => () =>
    refereeCall({ kind, slot });
  return (
    <>
      <span className="font-semibold">R{slot + 1}</span>
      <div className="flex flex-wrap gap-1" aria-label={`Calls for robot ${slot + 1}`}>
        <Button onClick={call('outOfBounds')}>Out</Button>
        <Button onClick={call('damaged')}>Damaged</Button>
        <Button onClick={call('pushedOut')}>Pushed out</Button>
        <Button onClick={call('multipleDefense')}>Multi-def.</Button>
      </div>
    </>
  );
}

function PenaltyRow({
  p,
  simTime,
  team,
  human,
}: {
  p: Penalty;
  simTime: number;
  team: 'home' | 'away' | null | undefined;
  human: boolean;
}) {
  const left = Math.max(0, p.until - simTime);
  return (
    <li className="flex items-center justify-between gap-2">
      <span>
        <span style={{ color: team ? TEAM_COLORS[team] : undefined }}>R{p.slot + 1}</span>{' '}
        {p.reason === 'outOfBounds' ? 'out of bounds' : 'damaged'} ·{' '}
        <span className="tabular-nums">
          {left > 0 ? `${formatClock(left)} left` : 'may return'}
        </span>
      </span>
      {human && (
        <Button
          onClick={() => useAppStore.getState().refereeCall({ kind: 'returnRobot', slot: p.slot })}
        >
          Return
        </Button>
      )}
    </li>
  );
}

function RefereeLog({ log }: { log: RefereeLogEntry[] }) {
  if (log.length === 0) return <p className="text-xs text-neutral-500">No referee decisions yet</p>;
  return (
    <ul className="max-h-40 space-y-1 overflow-y-auto text-xs" aria-label="Referee log">
      {[...log].reverse().map((e, i) => (
        <li key={`${e.t}-${i}`} title={e.detail}>
          <span className="tabular-nums text-neutral-500">
            {e.half === 1 ? 'H1' : 'H2'} {formatClock(e.clockS)}
          </span>{' '}
          <span className="font-medium text-neutral-200">
            {KIND_LABEL[e.kind]}
            {e.slot !== undefined ? ` R${e.slot + 1}` : ''}
          </span>
          {e.auto ? '' : ' (referee)'}
          <div className="text-neutral-400">{e.detail}</div>
        </li>
      ))}
    </ul>
  );
}

function useSimTime(): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT(simClient.latest?.[SnapshotIndex.simTime] ?? 0), 250);
    return () => clearInterval(id);
  }, []);
  return t;
}
