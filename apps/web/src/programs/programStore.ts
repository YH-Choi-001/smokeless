import type { Diagnostic } from '@rcj/compiler';
import { ROBOT_SLOTS } from '@rcj/protocol';
import { create } from 'zustand';
import { compilerClient } from '../compile/compilerClient';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import { storage } from '../storage/localStorage';
import { defaultSketch } from './defaultSketch';
import { programRuntime } from './programRuntime';

export type ProgramStatus =
  /** Compiled and loaded, waiting to be started (competition: on the whistle). */
  'ready' | 'idle' | 'compiling' | 'running' | 'stopped' | 'exited' | 'crashed' | 'error';

export interface ProgramSlot {
  source: string;
  /** Source of the last successful compile (null if never compiled). */
  compiledSource: string | null;
  status: ProgramStatus;
  message: string;
  diagnostics: Diagnostic[];
  serial: string;
  unresponsive: boolean;
}

interface ProgramState {
  slots: ProgramSlot[];
  activeTab: number;
  panelOpen: boolean;
  toolchain: { phase: 'cold' | 'loading' | 'ready'; done: number; total: number };
  /** True while "Compile" is compiling the robots on the field. */
  compilingAll: boolean;
  /** Result of the last "Compile" (e.g. which robot failed). */
  compileNotice: string;
  setSource(slot: number, source: string): void;
  setActiveTab(slot: number): void;
  setPanelOpen(open: boolean): void;
  /** Code panel: compile one robot and (in development mode) start it. */
  compileAndRun(slot: number): Promise<void>;
  /** Sim "Compile": compile every robot on the field whose code is not compiled. */
  compileField(): Promise<void>;
  stop(slot: number): void;
  clearSerial(slot: number): void;
}

const MAX_SERIAL_CHARS = 20_000;

/** A robot's current code has been compiled successfully. */
export function isCompiled(slot: ProgramSlot): boolean {
  return slot.compiledSource !== null && slot.compiledSource === slot.source;
}

/** Robot slots on the field whose current code is not compiled. */
export function uncompiledOnField(): number[] {
  const { deployed } = useAppStore.getState();
  const { slots } = useProgramStore.getState();
  return slots.flatMap((s, i) => (deployed[i] && !isCompiled(s) ? [i] : []));
}

export const useProgramStore = create<ProgramState>()((set, get) => {
  const patch = (slot: number, p: Partial<ProgramSlot>) =>
    set((s) => ({ slots: s.slots.map((x, i) => (i === slot ? { ...x, ...p } : x)) }));

  /**
   * Compiles one robot's code. On success the program is loaded; in development mode it is
   * also started (it waits on the paused simulation until Run). In a match, the whistle starts it.
   */
  const compileSlot = async (slot: number): Promise<boolean> => {
    const { source } = get().slots[slot]!;
    const competition = useAppStore.getState().mode === 'competition';
    programRuntime.stop(slot);
    patch(slot, { status: 'compiling', message: '', diagnostics: [], unresponsive: false });
    const result = await compilerClient.compile(source);
    set({ toolchain: { ...get().toolchain, phase: 'ready' } });
    if (!result.ok || !result.wasm) {
      const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
      patch(slot, {
        status: 'error',
        compiledSource: null,
        diagnostics: result.diagnostics,
        message: `${errors} error${errors === 1 ? '' : 's'}`,
      });
      return false;
    }
    // Deploy the robot if it is on the bench.
    if (!useAppStore.getState().deployed[slot]) useAppStore.getState().setDeployed(slot, true);
    const message = `compiled in ${(result.durationMs / 1000).toFixed(1)} s`;
    if (competition) {
      await programRuntime.load(slot, result.wasm);
      patch(slot, {
        status: 'ready',
        compiledSource: source,
        diagnostics: result.diagnostics,
        message,
      });
    } else {
      await programRuntime.start(slot, result.wasm);
      patch(slot, {
        status: 'running',
        compiledSource: source,
        diagnostics: result.diagnostics,
        message,
        serial: '',
      });
    }
    return true;
  };

  return {
    slots: Array.from({ length: ROBOT_SLOTS }, (_, slot) => ({
      source: defaultSketch(slot),
      compiledSource: null,
      status: 'idle',
      message: '',
      diagnostics: [],
      serial: '',
      unresponsive: false,
    })),
    activeTab: 0,
    panelOpen: false,
    toolchain: { phase: 'cold', done: 0, total: 0 },
    compilingAll: false,
    compileNotice: '',

    setSource: (slot, source) => {
      patch(slot, { source });
      scheduleSave(slot, source);
    },
    setActiveTab: (activeTab) => set({ activeTab }),
    setPanelOpen: (panelOpen) => {
      set({ panelOpen });
      if (panelOpen && get().toolchain.phase === 'cold') {
        set({ toolchain: { phase: 'loading', done: 0, total: 0 } });
        compilerClient.warmUp();
      }
    },

    compileAndRun: async (slot) => {
      await compileSlot(slot);
    },

    compileField: async () => {
      if (get().compilingAll) return;
      const todo = uncompiledOnField();
      if (todo.length === 0) return;
      set({ compilingAll: true, compileNotice: '' });
      if (get().toolchain.phase === 'cold')
        set({ toolchain: { phase: 'loading', done: 0, total: 0 } });
      const failed: number[] = [];
      for (const slot of todo) {
        if (!(await compileSlot(slot))) failed.push(slot);
      }
      set({
        compilingAll: false,
        compileNotice: failed.length
          ? `Compile failed for ${failed.map((s) => `R${s + 1}`).join(', ')}`
          : '',
      });
      // Show the first failing robot's errors.
      if (failed.length) set({ panelOpen: true, activeTab: failed[0]! });
    },

    stop: (slot) => {
      programRuntime.stop(slot);
      patch(slot, { status: 'stopped', message: '', unresponsive: false });
    },

    clearSerial: (slot) => patch(slot, { serial: '' }),
  };
});

// ---- wiring ------------------------------------------------------------------------------

const decoders = Array.from({ length: ROBOT_SLOTS }, () => new TextDecoder());

programRuntime.setListener({
  started(slot) {
    patchSlot(slot, { status: 'running', serial: '', unresponsive: false });
  },
  serial(slot, bytes) {
    const text = decoders[slot]!.decode(bytes, { stream: true });
    const cur = useProgramStore.getState().slots[slot]!.serial + text;
    patchSlot(slot, { serial: cur.length > MAX_SERIAL_CHARS ? cur.slice(-MAX_SERIAL_CHARS) : cur });
  },
  ended(slot, outcome) {
    switch (outcome.kind) {
      case 'stopped':
        patchSlot(slot, { status: 'stopped', unresponsive: false });
        break;
      case 'exited':
        patchSlot(slot, {
          status: 'exited',
          message: `exited with code ${outcome.code}`,
          unresponsive: false,
        });
        break;
      case 'crashed':
        patchSlot(slot, { status: 'crashed', message: outcome.message, unresponsive: false });
        break;
    }
  },
});

simClient.onProgramResponsiveness((slot, unresponsive) => patchSlot(slot, { unresponsive }));

compilerClient.onProgress((done, total) =>
  useProgramStore.setState({
    toolchain: { phase: done >= total && total > 0 ? 'ready' : 'loading', done, total },
  }),
);

function patchSlot(slot: number, p: Partial<ProgramSlot>): void {
  useProgramStore.setState((s) => ({
    slots: s.slots.map((x, i) => (i === slot ? { ...x, ...p } : x)),
  }));
}

const saveTimers = new Map<number, ReturnType<typeof setTimeout>>();
function scheduleSave(slot: number, source: string): void {
  clearTimeout(saveTimers.get(slot));
  saveTimers.set(
    slot,
    setTimeout(() => void storage.saveSketch(slot, source), 500),
  );
}

// Load saved sketches.
for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
  void storage.loadSketch(slot).then((source) => {
    if (source !== null) patchSlot(slot, { source });
  });
}

// ---- compile gate -------------------------------------------------------------------------
// The simulation may only run while every robot on the field runs compiled code: whenever that
// stops being true (code edited, an uncompiled robot deployed), it is paused.

function enforceCompileGate(): void {
  const app = useAppStore.getState();
  if (app.running && uncompiledOnField().length > 0) app.setRunning(false);
}
useProgramStore.subscribe(enforceCompileGate);
useAppStore.subscribe(enforceCompileGate);
enforceCompileGate();
