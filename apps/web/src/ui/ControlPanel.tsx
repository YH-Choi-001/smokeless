import { BALLS, getFieldSpec } from '@rcj/field-specs';
import {
  ROBOT_SLOTS,
  RobotField,
  SensorFrame,
  sensorOffset,
  SnapshotIndex,
  robotOffset,
  simYawToStudentDeg,
  type BallType,
  type FieldEdition,
  type GoalColor,
  type RuleSet,
  type SimEvent,
  type Team,
} from '@rcj/protocol';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isCompiled, useProgramStore } from '../programs/programStore';
import { useReplay } from '../replay/player';
import { canReplay, sessionReplay } from '../replay/recorder';
import { CAMERA_PRESETS, useCamera } from '../scene/cameraStore';
import { simClient } from '../sim/simClient';
import { useAppStore, type AppMode, type ViewMode } from '../state/store';
import { exportWorkspace, importWorkspace } from '../storage/workspace';
import { useHistory } from './HistoryPanel';
import { MatchPanel } from './MatchPanel';

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

export function ControlPanel() {
  // Narrow selectors: the sim worker updates the store several times a second (match clock,
  // physics events), and a whole-store subscription re-rendered the entire panel each time.
  const fieldEdition = useAppStore((s) => s.config.fieldEdition);
  const ruleSet = useAppStore((s) => s.config.ruleSet);
  const ballType = useAppStore((s) => s.config.ballType);
  const mode = useAppStore((s) => s.mode);
  const view = useAppStore((s) => s.view);
  const { setFieldEdition, setRuleSet, setMode, setBallType, setView } = useAppStore.getState();

  return (
    <aside className="absolute left-3 top-3 max-h-[calc(100%-1.5rem)] w-72 space-y-3 overflow-y-auto rounded-lg bg-neutral-950/85 p-4 text-sm shadow-xl backdrop-blur">
      <header>
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold">RCJ Soccer Simulator</h1>
          <CodeToggle />
        </div>
        <p className="text-xs text-neutral-400">
          Phase 7 · {mode} mode · <SimClock />
        </p>
      </header>

      <Row label="Field">
        <Segmented<FieldEdition>
          label="Field edition"
          value={fieldEdition}
          options={[
            ['2018', '2018'],
            ['2026', '2026'],
          ]}
          onChange={setFieldEdition}
        />
      </Row>
      <Row label="Rules">
        <Segmented<RuleSet>
          label="Rule set"
          value={ruleSet}
          options={[
            ['2018', '2018'],
            ['2026', '2026'],
          ]}
          onChange={setRuleSet}
        />
      </Row>
      <Row label="Mode">
        <Segmented<AppMode>
          label="Mode"
          value={mode}
          options={[
            ['development', 'Dev'],
            ['competition', 'Match'],
          ]}
          onChange={setMode}
        />
      </Row>
      <Row label="Ball">
        <select
          className="w-full rounded bg-neutral-800 px-2 py-1"
          value={ballType}
          onChange={(e) => setBallType(e.target.value as BallType)}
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
          label="View"
          value={view}
          options={[
            ['2d', '2D'],
            ['3d', '3D'],
          ]}
          onChange={setView}
        />
      </Row>

      <CameraRow view={view} />

      <SimControls />

      <ReplayRow />

      <RobotsSection />

      {mode === 'competition' ? <MatchPanel /> : null}

      <BallControls hidden={mode === 'competition'} />

      <PhysicsEvents />
      <FilesRow />
    </aside>
  );
}

/** Development mode: shoot, kick or reset the ball. */
function BallControls({ hidden }: { hidden: boolean }) {
  const fieldEdition = useAppStore((s) => s.config.fieldEdition);
  const shotSpeed = useAppStore((s) => s.shotSpeed);
  const { setShotSpeed, resetRobots } = useAppStore.getState();
  const spec = getFieldSpec(fieldEdition);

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
      vx: ((tx - bx) / d) * shotSpeed,
      vz: (-bz / d) * shotSpeed,
    });
  };

  const randomKick = () => {
    const a = Math.random() * 2 * Math.PI;
    simClient.send({
      type: 'setBallVelocity',
      vx: Math.cos(a) * shotSpeed,
      vz: Math.sin(a) * shotSpeed,
    });
  };

  return (
    <Row label="Ball" hidden={hidden}>
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0.5}
            max={6}
            step={0.5}
            value={shotSpeed}
            onChange={(e) => setShotSpeed(Number(e.target.value))}
            className="flex-1"
            aria-label="Shot speed"
          />
          <span className="w-14 text-right tabular-nums">{shotSpeed.toFixed(1)} m/s</span>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button onClick={() => shootAt('yellow')}>→ Yellow</Button>
          <Button onClick={() => shootAt('blue')}>→ Blue</Button>
          <Button onClick={randomKick}>Random</Button>
          <Button
            onClick={() => {
              simClient.send({ type: 'resetBall' });
              resetRobots();
            }}
          >
            Reset
          </Button>
        </div>
        <p className="text-xs text-neutral-400">Double-click the floor to place the ball.</p>
      </div>
    </Row>
  );
}

/** The latest physics events (contacts, goal back-wall hits). */
function PhysicsEvents() {
  const events = useAppStore((s) => s.events);
  const { clearEvents } = useAppStore.getState();
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs uppercase tracking-wide text-neutral-400">Physics events</span>
        <button className="text-xs text-neutral-400 hover:text-neutral-200" onClick={clearEvents}>
          clear
        </button>
      </div>
      <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs tabular-nums">
        {events.length === 0 && <li className="text-neutral-500">none yet</li>}
        {events.map(({ id, event }) => (
          <li key={id}>
            {event.simTime.toFixed(2)} s · <EventText event={event} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Compile / Run / Step / speed. The simulation only runs while every robot on the field runs
 * compiled code (the compile gate in programStore pauses it otherwise).
 */
function SimControls() {
  const running = useAppStore((s) => s.running);
  const speed = useAppStore((s) => s.speed);
  const deployed = useAppStore((s) => s.deployed);
  const slots = useProgramStore((s) => s.slots);
  const compilingAll = useProgramStore((s) => s.compilingAll);
  const notice = useProgramStore((s) => s.compileNotice);
  const toolchain = useProgramStore((s) => s.toolchain);
  const { setRunning, setSpeed } = useAppStore.getState();
  const pending = slots.flatMap((p, i) => (deployed[i] && !isCompiled(p) ? [i] : []));
  const compiling = compilingAll || slots.some((p) => p.status === 'compiling');
  const canRun = pending.length === 0 && !compiling;
  const actual = useActualSpeed(running);

  let status = '';
  if (compiling) {
    status =
      toolchain.phase === 'loading' && toolchain.total > 0
        ? `Downloading the compiler (first time only)… ${Math.round((toolchain.done / toolchain.total) * 100)}%`
        : 'Compiling…';
  } else if (notice) status = notice;
  else if (pending.length > 0) {
    status = `${pending.map((i) => `R${i + 1}`).join(', ')} need${pending.length === 1 ? 's' : ''} compiling before the simulation can run`;
  } else if (running && actual !== null && actual < 0.85 * speed) {
    status = `Running at ${actual.toFixed(actual < 1 ? 2 : 1)}×: this computer cannot keep up with ${speed}×`;
  }

  return (
    <div className="space-y-1">
      <Row label="Sim">
        <div className="flex gap-1">
          <Button
            onClick={() => void useProgramStore.getState().compileField()}
            disabled={pending.length === 0 || compiling}
          >
            Compile
          </Button>
          <Button onClick={() => setRunning(!running)} disabled={!running && !canRun}>
            {running ? 'Pause' : 'Run'}
          </Button>
          <Button
            disabled={running || !canRun}
            onClick={() => simClient.send({ type: 'step', steps: 10 })}
          >
            Step
          </Button>
          <select
            className="rounded bg-neutral-800 px-1"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            aria-label="Simulation speed"
          >
            {SPEEDS.map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </div>
      </Row>
      {status ? (
        <p
          className={`text-xs ${notice && !compiling ? 'text-red-400' : 'text-amber-300'}`}
          role="status"
          aria-label="Simulation status"
        >
          {status}
        </p>
      ) : null}
    </div>
  );
}

/** Sim seconds per wall-clock second over the last ~2 s (null until measured). */
function useActualSpeed(running: boolean): number | null {
  const [actual, setActual] = useState<number | null>(null);
  const samples = useRef<{ wall: number; sim: number }[]>([]);
  useEffect(() => {
    samples.current = [];
    setActual(null);
    if (!running) return;
    const id = setInterval(() => {
      const sim = simClient.latest?.[SnapshotIndex.simTime];
      if (sim === undefined) return;
      const list = samples.current;
      list.push({ wall: performance.now(), sim });
      while (list.length > 5) list.shift();
      if (list.length < 5) return;
      const a = list[0]!;
      const b = list[list.length - 1]!;
      setActual((b.sim - a.sim) / ((b.wall - a.wall) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [running]);
  return actual;
}

/** 3D camera presets; in 2D, "Fit" undoes panning and zooming. */
function CameraRow({ view }: { view: ViewMode }) {
  const preset = useCamera((s) => s.preset);
  const setPreset = useCamera((s) => s.setPreset);
  return (
    <Row label="Camera">
      {view === '3d' ? (
        <div role="group" aria-label="Camera" className="flex flex-wrap gap-1">
          {CAMERA_PRESETS.map((p) => (
            <button
              key={p.id}
              className={`rounded px-1.5 py-0.5 text-xs ${preset === p.id ? 'bg-emerald-600 text-white' : 'bg-neutral-800 hover:bg-neutral-700'}`}
              onClick={() => setPreset(p.id)}
              title={p.title}
              aria-pressed={preset === p.id}
            >
              {p.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex">
          <Button onClick={() => setPreset(preset)} title="Fit the field in the view">
            Fit
          </Button>
        </div>
      )}
    </Row>
  );
}

/** Watch what just happened again (the flight recorder keeps the last 30 minutes). */
function ReplayRow() {
  const active = useReplay((s) => s.active);
  // Re-render every second so the buttons enable once there is something recorded.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const open = (lastS: number | null) => {
    const replay = sessionReplay();
    if (!replay) return;
    useAppStore.getState().setRunning(false);
    const r = useReplay.getState();
    r.open(replay, { play: lastS !== null });
    if (lastS !== null) r.seek(useReplay.getState().end - lastS);
  };
  return (
    <Row label="Replay">
      <div className="flex gap-1">
        <Button
          onClick={() => open(10)}
          disabled={active || !canReplay()}
          title="Replay the last 10 seconds"
        >
          Last 10 s
        </Button>
        <Button
          onClick={() => open(null)}
          disabled={active || !canReplay()}
          title="Everything recorded since the field was set up (up to 30 min)"
        >
          Whole session
        </Button>
      </div>
    </Row>
  );
}

/** Workspace files and saved matches. */
function FilesRow() {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  return (
    <div className="space-y-1">
      <Row label="Files">
        <div className="flex gap-1">
          <Button onClick={exportWorkspace} title="Download the four sketches and this setup">
            Export
          </Button>
          <Button onClick={() => input.current?.click()} title="Load a workspace file">
            Import
          </Button>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="Import workspace file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              importWorkspace(file).then(
                () =>
                  setMessage({
                    text: `Imported ${file.name}: compile before running`,
                    error: false,
                  }),
                (err: unknown) =>
                  setMessage({
                    text: err instanceof Error ? err.message : String(err),
                    error: true,
                  }),
              );
            }}
          />
          <Button onClick={() => useHistory.getState().setOpen(true)} title="Saved matches">
            History
          </Button>
        </div>
      </Row>
      {message ? (
        <p
          className={`text-xs ${message.error ? 'text-red-400' : 'text-neutral-400'}`}
          aria-label="Files status"
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

function CodeToggle() {
  const open = useProgramStore((s) => s.panelOpen);
  return (
    <button
      className={`rounded px-2 py-0.5 text-xs font-mono ${open ? 'bg-emerald-600' : 'bg-neutral-700 hover:bg-neutral-600'}`}
      onClick={() => useProgramStore.getState().setPanelOpen(!open)}
      aria-pressed={open}
    >
      {'</>'} Code
    </button>
  );
}

function RobotsSection() {
  const deployed = useAppStore((s) => s.deployed);
  const selected = useAppStore((s) => s.selectedSlot);
  const driveSpeed = useAppStore((s) => s.driveSpeed);
  const showSensors = useAppStore((s) => s.showSensors);
  const mode = useAppStore((s) => s.mode);
  const teams = useAppStore((s) => s.matchConfig.teams);
  const setupLocked = useAppStore((s) => !!s.match && s.match.phase !== 'setup');
  const { setDeployed, selectSlot, setDriveSpeed, setShowSensors, setTeam } =
    useAppStore.getState();
  return (
    <div className="space-y-2">
      <span className="text-xs uppercase tracking-wide text-neutral-400">Robots</span>
      <div className="grid grid-cols-4 gap-1">
        {Array.from({ length: ROBOT_SLOTS }, (_, slot) => (
          <div
            key={slot}
            className={`rounded border p-1 text-center ${selected === slot ? 'border-emerald-500' : 'border-neutral-700'}`}
          >
            <button
              className="w-full text-xs font-semibold"
              onClick={() => selectSlot(slot)}
              title={`Select this robot (key ${slot + 1})`}
              aria-pressed={selected === slot}
            >
              R{slot + 1}
            </button>
            {mode === 'competition' ? (
              <select
                className="mt-1 w-full rounded bg-neutral-800 text-[10px]"
                value={teams[slot] ?? ''}
                disabled={setupLocked}
                onChange={(e) => setTeam(slot, (e.target.value || null) as Team | null)}
                aria-label={`Team of robot ${slot + 1}`}
              >
                <option value="">bench</option>
                <option value="home">home</option>
                <option value="away">away</option>
              </select>
            ) : (
              <label className="mt-1 flex items-center justify-center gap-1 text-[10px] text-neutral-400">
                <input
                  type="checkbox"
                  checked={deployed[slot]}
                  onChange={(e) => setDeployed(slot, e.target.checked)}
                  aria-label={`Deploy robot ${slot + 1}`}
                />
                field
              </label>
            )}
          </div>
        ))}
      </div>
      <div className={`flex items-center gap-2 ${mode === 'competition' ? 'hidden' : ''}`}>
        <span className="text-xs text-neutral-400">Drive</span>
        <input
          type="range"
          min={30}
          max={255}
          step={5}
          value={driveSpeed}
          onChange={(e) => setDriveSpeed(Number(e.target.value))}
          className="flex-1"
          aria-label="Keyboard drive speed"
        />
        <span className="w-8 text-right tabular-nums">{driveSpeed}</span>
      </div>
      <RobotTelemetry slot={selected} />
      {mode === 'development' ? (
        <div className="text-xs">
          <Button
            onClick={() => simClient.send({ type: 'clearGyroDrift', slot: selected })}
            disabled={!deployed[selected]}
            title={`Clear R${selected + 1}'s gyro drift: 0° is the heading it started with`}
          >
            re-0°
          </Button>
        </div>
      ) : null}
      <label className="flex items-center gap-2 text-xs text-neutral-400">
        <input
          type="checkbox"
          checked={showSensors}
          onChange={(e) => setShowSensors(e.target.checked)}
        />
        Sensor overlay (IR red, bearing yellow, ultrasonic blue, grayscale dots)
      </label>
      {mode === 'development' ? (
        <p className="text-xs text-neutral-400">
          1–4 select · W/A/S/D move · Q/E turn · Space kick · F dribbler · Shift + double-click
          floor moves R{selected + 1}
        </p>
      ) : null}
    </div>
  );
}

function RobotTelemetry({ slot }: { slot: number }) {
  const [text, setText] = useState('');
  useEffect(() => {
    const id = setInterval(() => {
      const snap = simClient.latest;
      const base = robotOffset(slot);
      if (!snap || snap[base + RobotField.present] !== 1) {
        setText(`R${slot + 1} is on the bench`);
        return;
      }
      const heading = Math.round(simYawToStudentDeg(snap[base + RobotField.yaw]!)) % 360;
      const speed = snap[base + RobotField.speed]!;
      const drib = snap[base + RobotField.dribbler]! > 0 ? 'on' : 'off';
      const s = sensorOffset(slot);
      const angle = snap[s + SensorFrame.IR_BALL_ANGLE]!;
      const uts = [0, 1, 2, 3].map((i) => snap[s + SensorFrame.UTS + i]!);
      let white = 0;
      for (let k = 0; k < 32; k++) if (snap[s + SensorFrame.ANALOG + k]! >= 512) white++;
      const gyro = Math.round(snap[s + SensorFrame.HEADING]!) % 360;
      setText(
        `R${slot + 1} · ${speed.toFixed(2)} m/s · heading ${heading}° · dribbler ${drib}\n` +
          `IR ${angle > 360 ? 'no ball' : `${angle}°`} max ${snap[s + SensorFrame.IR_MAX_VAL]} avg ${snap[s + SensorFrame.IR_AVG_VAL]}` +
          ` · US F${uts[0]} L${uts[1]} R${uts[2]} B${uts[3]} · white ${white}/32 · gyro ${gyro}°`,
      );
    }, 100);
    return () => clearInterval(id);
  }, [slot]);
  return <p className="whitespace-pre-line text-xs tabular-nums text-neutral-300">{text}</p>;
}

function EventText({ event }: { event: SimEvent }) {
  switch (event.kind) {
    case 'ballTouchedGoalBack':
      return (
        <>
          ball hit <GoalName goal={event.goal} /> goal back wall
        </>
      );
    case 'kick':
      return <>R{event.slot + 1} kicked</>;
  }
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

export function Row({
  label,
  children,
  hidden,
}: {
  label: string;
  children: ReactNode;
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <div className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
      <span className="text-xs uppercase tracking-wide text-neutral-400">{label}</span>
      {children}
    </div>
  );
}

export function Button(props: {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      className="rounded bg-neutral-700 px-2 py-1 hover:bg-neutral-600 disabled:opacity-40"
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
    >
      {props.children}
    </button>
  );
}

export function Segmented<T extends string>(props: {
  /** Accessible group name (also used by tests). */
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      className="flex overflow-hidden rounded bg-neutral-800"
    >
      {props.options.map(([v, label]) => (
        <button
          key={v}
          className={`flex-1 px-2 py-1 ${props.value === v ? 'bg-emerald-600 text-white' : 'hover:bg-neutral-700'}`}
          onClick={() => props.onChange(v)}
          aria-pressed={props.value === v}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
