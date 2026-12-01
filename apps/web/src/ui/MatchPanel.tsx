import { matchFormat, otherGoal, type GoalColor, type RefereeMode, type Team } from '@rcj/protocol';
import { finalScore } from '@rcj/referee';
import { useSound } from '../audio/refereeSounds';
import { useAppStore } from '../state/store';
import { Button, Row, Segmented } from './ControlPanel';
import { downloadMatchRecord, lastMatchRecord } from '../storage/matchRecords';
import { TEAM_COLORS } from './matchFormat';
import { RefereePanel } from './RefereePanel';

/** Competition mode: match setup (R3, R5) and the match controls for each phase. */
export function MatchPanel() {
  const config = useAppStore((s) => s.matchConfig);
  const match = useAppStore((s) => s.match);
  const notice = useAppStore((s) => s.matchNotice);
  const ruleSet = useAppStore((s) => s.config.ruleSet);
  const refereeMode = useAppStore((s) => s.refereeMode);
  const human = refereeMode === 'human';
  const { updateMatchConfig, matchEvent, setRefereeMode } = useAppStore.getState();
  const format = matchFormat(config);
  const phase = match?.phase ?? 'setup';
  const locked = phase !== 'setup';

  const coinToss = () => {
    // Coin toss (R2018 §1.2, 2026 §2.2.1): ends and first kick-off. UI input, not simulation.
    updateMatchConfig({
      homeAttacksFirst: Math.random() < 0.5 ? 'yellow' : 'blue',
      kickoffFirst: Math.random() < 0.5 ? 'home' : 'away',
    });
  };

  return (
    <section className="space-y-2 rounded border border-neutral-800 p-2" aria-label="Match">
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-wide text-neutral-400">Match</span>
        <span
          className={`text-xs font-semibold ${format.valid ? 'text-neutral-200' : 'text-amber-400'}`}
        >
          {format.valid ? format.label : format.problem}
        </span>
      </div>

      <fieldset disabled={locked} className="space-y-2 disabled:opacity-50">
        <Row label="Home">
          <Segmented<GoalColor>
            label="Goal home attacks first"
            value={config.homeAttacksFirst}
            options={[
              ['yellow', '→ yellow'],
              ['blue', '→ blue'],
            ]}
            onChange={(g) => updateMatchConfig({ homeAttacksFirst: g })}
          />
        </Row>
        <Row label="Kick-off">
          <div className="flex gap-1">
            <Segmented<Team>
              label="First kick-off"
              value={config.kickoffFirst}
              options={[
                ['home', 'home'],
                ['away', 'away'],
              ]}
              onChange={(t) => updateMatchConfig({ kickoffFirst: t })}
            />
            <Button onClick={coinToss}>Toss</Button>
          </div>
        </Row>
        <div className="grid grid-cols-3 gap-1 text-xs">
          <NumberField
            label="Half (min)"
            value={config.halfDurationS / 60}
            step={0.5}
            min={0.5}
            onChange={(v) => updateMatchConfig({ halfDurationS: v * 60 })}
          />
          <NumberField
            label="Break (min)"
            value={config.breakDurationS / 60}
            step={0.5}
            min={0}
            onChange={(v) => updateMatchConfig({ breakDurationS: v * 60 })}
          />
          <NumberField
            label="Penalty (s)"
            value={config.penaltyDurationS}
            step={5}
            min={0}
            onChange={(v) => updateMatchConfig({ penaltyDurationS: v })}
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-neutral-300">
          <input
            type="checkbox"
            checked={config.useTimers}
            onChange={(e) => updateMatchConfig({ useTimers: e.target.checked })}
          />
          Countdown timers (end halves and the break automatically)
        </label>
      </fieldset>

      <Row label="Referee">
        <Segmented<RefereeMode>
          label="Referee mode"
          value={refereeMode}
          options={[
            ['auto', 'Auto'],
            ['human', 'Human'],
          ]}
          onChange={setRefereeMode}
        />
      </Row>
      <p className="text-xs text-neutral-500">
        {refereeMode === 'auto'
          ? 'The automatic referee runs the match; you can only pause.'
          : 'You are the only referee: make every call yourself.'}
      </p>
      <SoundRow />

      <div className="flex flex-wrap gap-1">
        {phase === 'setup' && (
          <Button onClick={() => matchEvent({ type: 'start' })} disabled={!format.valid}>
            Start match
          </Button>
        )}
        {phase === 'kickoff' && human && (
          <Button onClick={() => matchEvent({ type: 'whistle' })}>▶ Whistle</Button>
        )}
        {phase === 'kickoff' && !human && (
          <span className="text-xs text-neutral-400">The referee whistles in a moment…</span>
        )}
        {phase === 'playing' && human && (
          <>
            <Button onClick={() => matchEvent({ type: 'goal', team: 'home' })}>Goal home</Button>
            <Button onClick={() => matchEvent({ type: 'goal', team: 'away' })}>Goal away</Button>
          </>
        )}
        {(phase === 'playing' || phase === 'kickoff') && human && (
          <Button onClick={() => matchEvent({ type: 'endHalf' })}>End half</Button>
        )}
        {phase === 'halftime' && (human || !config.useTimers) && (
          <Button onClick={() => matchEvent({ type: 'startSecondHalf' })}>Start 2nd half</Button>
        )}
        {phase !== 'setup' && (
          <Button onClick={() => matchEvent({ type: 'reset' })}>Reset match</Button>
        )}
      </div>
      {phase === 'playing' && !human && !config.useTimers && (
        <p className="text-xs text-neutral-500">Timers are off: play continues until you reset.</p>
      )}
      {phase === 'finished' && match && (
        <div className="flex items-center justify-between gap-2 text-xs text-neutral-200">
          <span>
            Result: home {finalScore(match, ruleSet).home} – {finalScore(match, ruleSet).away} away
            {match.endReason ? ` (${match.endReason})` : ''}
          </span>
          <Button
            onClick={() => {
              const r = lastMatchRecord();
              if (r) downloadMatchRecord(r);
            }}
          >
            Record ⤓
          </Button>
        </div>
      )}
      <RefereePanel />
      {notice && <p className="text-xs text-amber-400">{notice}</p>}
      {match && phase !== 'setup' && (
        <p className="text-xs text-neutral-400">
          <span style={{ color: TEAM_COLORS.home }}>home</span> attacks {match.homeAttacks} ·{' '}
          <span style={{ color: TEAM_COLORS.away }}>away</span> attacks{' '}
          {otherGoal(match.homeAttacks)}
        </p>
      )}
    </section>
  );
}

/** Whistles and spoken calls (match mode); remembered in this browser. */
function SoundRow() {
  const enabled = useSound((s) => s.enabled);
  const volume = useSound((s) => s.volume);
  const { setEnabled, setVolume } = useSound.getState();
  return (
    <div className="flex items-center gap-2 text-xs text-neutral-300">
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          aria-label="Referee sounds"
        />
        Referee sounds
      </label>
      <input
        type="range"
        className="min-w-0 flex-1"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        disabled={!enabled}
        onChange={(e) => setVolume(Number(e.target.value))}
        aria-label="Referee sound volume"
      />
    </div>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  step: number;
  min: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-0.5 text-neutral-400">
      {props.label}
      <input
        type="number"
        className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100"
        value={props.value}
        step={props.step}
        min={props.min}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= props.min) props.onChange(v);
        }}
      />
    </label>
  );
}
