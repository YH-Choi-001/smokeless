import { ROBOT_SLOTS } from '@rcj/protocol';
import { Suspense, lazy, useEffect, useRef, type ReactNode } from 'react';
import { useProgramStore, type ProgramSlot } from '../../programs/programStore';
import { useAppStore } from '../../state/store';

const SketchEditor = lazy(() => import('./SketchEditor'));

export const CODE_PANEL_PX = 560;

/** Right-hand panel: per-robot sketch editor, compile/run controls and serial console. */
export function CodePanel() {
  const open = useProgramStore((s) => s.panelOpen);
  const tab = useProgramStore((s) => s.activeTab);
  const slots = useProgramStore((s) => s.slots);
  const { setActiveTab, setPanelOpen } = useProgramStore.getState();
  if (!open) return null;
  const slot = slots[tab]!;

  return (
    <aside
      className="absolute bottom-3 right-3 top-3 flex flex-col overflow-hidden rounded-lg bg-neutral-950/95 text-sm shadow-xl"
      style={{ width: CODE_PANEL_PX }}
      aria-label="Code panel"
    >
      <div className="flex items-center border-b border-neutral-800">
        {Array.from({ length: ROBOT_SLOTS }, (_, i) => (
          <button
            key={i}
            onClick={() => setActiveTab(i)}
            className={`flex items-center gap-1.5 px-3 py-2 ${i === tab ? 'bg-neutral-800 text-white' : 'text-neutral-400 hover:text-neutral-200'}`}
          >
            <StatusDot slot={slots[i]!} />R{i + 1}
          </button>
        ))}
        <div className="flex-1" />
        <button
          className="px-3 text-neutral-400 hover:text-white"
          onClick={() => setPanelOpen(false)}
          aria-label="Close code panel"
        >
          ✕
        </button>
      </div>
      <Toolbar slot={tab} state={slot} />
      <ToolchainProgress />
      <div className="min-h-0 flex-1">
        <Suspense fallback={<p className="p-4 text-neutral-400">Loading editor…</p>}>
          <SketchEditor slot={tab} />
        </Suspense>
      </div>
      <Diagnostics state={slot} />
      <SerialConsole slot={tab} text={slot.serial} />
    </aside>
  );
}

function StatusDot({ slot }: { slot: ProgramSlot }) {
  const color = slot.unresponsive
    ? 'bg-amber-400'
    : {
        ready: 'bg-sky-600',
        idle: 'bg-neutral-600',
        compiling: 'bg-sky-400 animate-pulse',
        running: 'bg-emerald-400',
        stopped: 'bg-neutral-500',
        exited: 'bg-neutral-400',
        crashed: 'bg-red-500',
        error: 'bg-red-500',
      }[slot.status];
  return <span className={`inline-block h-2 w-2 rounded-full ${color}`} />;
}

function Toolbar({ slot, state }: { slot: number; state: ProgramSlot }) {
  const { compileAndRun, stop } = useProgramStore.getState();
  const competition = useAppStore((s) => s.mode === 'competition');
  const busy = state.status === 'compiling';
  const status = state.unresponsive
    ? 'Unresponsive: a loop without delay() or sensor calls?'
    : {
        ready: 'Compiled · starts on the whistle',
        idle: 'Not running',
        compiling: 'Compiling…',
        running: 'Running',
        stopped: 'Stopped',
        exited: 'Program ended',
        crashed: 'Crashed',
        error: 'Compile failed',
      }[state.status];
  return (
    <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2">
      <ToolButton onClick={() => void compileAndRun(slot)} disabled={busy} primary>
        {competition ? 'Compile' : '▶ Compile & run'}
      </ToolButton>
      <ToolButton onClick={() => stop(slot)} disabled={state.status !== 'running'}>
        ■ Stop
      </ToolButton>
      <span className="ml-2 truncate text-xs text-neutral-300" role="status">
        {status}
        {state.message ? <span className="text-neutral-500"> · {state.message}</span> : null}
      </span>
    </div>
  );
}

function ToolchainProgress() {
  const tc = useProgramStore((s) => s.toolchain);
  const compiling = useProgramStore((s) => s.slots.some((x) => x.status === 'compiling'));
  if (tc.phase !== 'loading' || (tc.total === 0 && !compiling)) return null;
  const pct = tc.total > 0 ? Math.round((tc.done / tc.total) * 100) : 0;
  return (
    <div className="border-b border-neutral-800 px-3 py-2 text-xs text-neutral-300">
      Downloading the C++ compiler (first time only, ≈ {Math.round(tc.total / 1e6) || 100} MB)…{' '}
      {pct}%
      <div className="mt-1 h-1 rounded bg-neutral-800">
        <div className="h-1 rounded bg-sky-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Diagnostics({ state }: { state: ProgramSlot }) {
  const shown = state.diagnostics.filter((d) => d.severity !== 'note');
  if (shown.length === 0) return null;
  const jump = async (line?: number, column?: number) => {
    if (!line) return;
    const { editorHandle } = await import('./SketchEditor');
    editorHandle.current?.revealLineInCenter(line);
    editorHandle.current?.setPosition({ lineNumber: line, column: column ?? 1 });
    editorHandle.current?.focus();
  };
  return (
    <ul
      className="max-h-28 overflow-y-auto border-t border-neutral-800 px-3 py-2 font-mono text-xs"
      aria-label="Diagnostics"
    >
      {shown.map((d, i) => (
        <li key={i}>
          <button className="text-left hover:underline" onClick={() => void jump(d.line, d.column)}>
            <span className={d.severity === 'error' ? 'text-red-400' : 'text-amber-300'}>
              {d.severity}
            </span>
            {d.line ? <span className="text-neutral-500"> line {d.line}</span> : null}: {d.message}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SerialConsole({ slot, text }: { slot: number; text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <div className="border-t border-neutral-800">
      <div className="flex items-center justify-between px-3 pt-1.5 text-xs text-neutral-400">
        <span>Serial monitor</span>
        <button
          className="hover:text-neutral-200"
          onClick={() => useProgramStore.getState().clearSerial(slot)}
        >
          clear
        </button>
      </div>
      <pre
        ref={ref}
        className="h-36 overflow-y-auto whitespace-pre-wrap px-3 py-1.5 font-mono text-xs text-emerald-200"
        aria-label="Serial output"
      >
        {text}
      </pre>
    </div>
  );
}

function ToolButton(props: {
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      className={`rounded px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${props.primary ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-neutral-700 hover:bg-neutral-600'}`}
    >
      {props.children}
    </button>
  );
}
