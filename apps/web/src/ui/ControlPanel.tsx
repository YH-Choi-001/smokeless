import { BALLS, getFieldSpec } from '@rcj/field-specs';
import { SnapshotIndex, type BallType, type FieldEdition, type GoalColor } from '@rcj/protocol';
import { useEffect, useState, type ReactNode } from 'react';
import { simClient } from '../sim/simClient';
import { useAppStore, type ViewMode } from '../state/store';

const SPEEDS = [0.25, 0.5, 1, 2, 4];

export function ControlPanel() {
  const s = useAppStore();
  const spec = getFieldSpec(s.config.fieldEdition);

  const shootAt = (goal: GoalColor) => {
    const snap = simClient.latest;
    if (!snap) return;
    const side = goal === 'yellow' ? spec.yellowGoalSide : -spec.yellowGoalSide;
    const bx = snap[SnapshotIndex.ballPos]!;
    const bz = snap[SnapshotIndex.ballPos + 2]!;
    const tx = side * (spec.playLength / 2 + 0.05);
    const d = Math.hypot(tx - bx, -bz) || 1;
    simClient.send({
      type: 'setBallVelocity',
      vx: ((tx - bx) / d) * s.shotSpeed,
      vz: (-bz / d) * s.shotSpeed,
    });
  };

  const randomKick = () => {
    const a = Math.random() * 2 * Math.PI;
    simClient.send({
      type: 'setBallVelocity',
      vx: Math.cos(a) * s.shotSpeed,
      vz: Math.sin(a) * s.shotSpeed,
    });
  };

  return (
    <aside className="absolute left-3 top-3 w-72 space-y-3 rounded-lg bg-neutral-950/85 p-4 text-sm shadow-xl backdrop-blur">
      <header>
        <h1 className="text-base font-semibold">RCJ Soccer Simulator</h1>
        <p className="text-xs text-neutral-400">
          Phase 1 · development mode · <SimClock />
        </p>
      </header>

      <Row label="Field">
        <Segmented<FieldEdition>
          value={s.config.fieldEdition}
          options={[
            ['2018', '2018'],
            ['2026', '2026'],
          ]}
          onChange={s.setFieldEdition}
        />
      </Row>
      <Row label="Ball">
        <select
          className="w-full rounded bg-neutral-800 px-2 py-1"
          value={s.config.ballType}
          onChange={(e) => s.setBallType(e.target.value as BallType)}
        >
          {Object.values(BALLS).map((b) => (
            <option key={b.type} value={b.type}>
              {b.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="View">
        <Segmented<ViewMode>
          value={s.view}
          options={[
            ['2d', '2D'],
            ['3d', '3D'],
          ]}
          onChange={s.setView}
        />
      </Row>

      <Row label="Sim">
        <div className="flex gap-1">
          <Button onClick={() => s.setRunning(!s.running)}>{s.running ? 'Pause' : 'Run'}</Button>
          <Button disabled={s.running} onClick={() => simClient.send({ type: 'step', steps: 10 })}>
            Step
          </Button>
          <select
            className="rounded bg-neutral-800 px-1"
            value={s.speed}
            onChange={(e) => s.setSpeed(Number(e.target.value))}
          >
            {SPEEDS.map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </div>
      </Row>

      <Row label="Ball">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0.5}
              max={6}
              step={0.5}
              value={s.shotSpeed}
              onChange={(e) => s.setShotSpeed(Number(e.target.value))}
              className="flex-1"
            />
            <span className="w-14 text-right tabular-nums">{s.shotSpeed.toFixed(1)} m/s</span>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button onClick={() => shootAt('yellow')}>→ Yellow</Button>
            <Button onClick={() => shootAt('blue')}>→ Blue</Button>
            <Button onClick={randomKick}>Random</Button>
            <Button onClick={() => simClient.send({ type: 'resetBall' })}>Reset</Button>
          </div>
          <p className="text-xs text-neutral-400">Double-click the floor to place the ball.</p>
        </div>
      </Row>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-neutral-400">Physics events</span>
          <button
            className="text-xs text-neutral-400 hover:text-neutral-200"
            onClick={s.clearEvents}
          >
            clear
          </button>
        </div>
        <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs tabular-nums">
          {s.events.length === 0 && <li className="text-neutral-500">none yet</li>}
          {s.events.map(({ id, event }) => (
            <li key={id}>
              {event.simTime.toFixed(2)} s · ball hit <GoalName goal={event.goal} /> goal back wall
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function SimClock() {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT(simClient.latest?.[SnapshotIndex.simTime] ?? 0), 100);
    return () => clearInterval(id);
  }, []);
  return <span className="tabular-nums">t = {t.toFixed(1)} s</span>;
}

function GoalName({ goal }: { goal: GoalColor }) {
  return <span className={goal === 'yellow' ? 'text-yellow-400' : 'text-blue-400'}>{goal}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
      <span className="text-xs uppercase tracking-wide text-neutral-400">{label}</span>
      {children}
    </div>
  );
}

function Button(props: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      className="rounded bg-neutral-700 px-2 py-1 hover:bg-neutral-600 disabled:opacity-40"
      onClick={props.onClick}
      disabled={props.disabled}
    >
      {props.children}
    </button>
  );
}

function Segmented<T extends string>(props: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex overflow-hidden rounded bg-neutral-800">
      {props.options.map(([v, label]) => (
        <button
          key={v}
          className={`flex-1 px-2 py-1 ${props.value === v ? 'bg-emerald-600 text-white' : 'hover:bg-neutral-700'}`}
          onClick={() => props.onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
