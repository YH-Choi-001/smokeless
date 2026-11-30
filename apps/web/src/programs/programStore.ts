import type { Diagnostic } from '@rcj/compiler';
import { ROBOT_SLOTS } from '@rcj/protocol';
import { create } from 'zustand';
import { compilerClient } from '../compile/compilerClient';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';
import { sketchStore } from '../storage/sketchStore';
import { defaultSketch } from './defaultSketch';
import { programRuntime } from './programRuntime';

export type ProgramStatus =
  'idle' | 'compiling' | 'running' | 'stopped' | 'exited' | 'crashed' | 'error';

export interface ProgramSlot {
  source: string;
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
  setSource(slot: number, source: string): void;
  setActiveTab(slot: number): void;
  setPanelOpen(open: boolean): void;
  compileAndRun(slot: number): Promise<void>;
  stop(slot: number): void;
  clearSerial(slot: number): void;
}

const MAX_SERIAL_CHARS = 20_000;

export const useProgramStore = create<ProgramState>()((set, get) => {
  const patch = (slot: number, p: Partial<ProgramSlot>) =>
    set((s) => ({ slots: s.slots.map((x, i) => (i === slot ? { ...x, ...p } : x)) }));

  return {
    slots: Array.from({ length: ROBOT_SLOTS }, (_, slot) => ({
      source: defaultSketch(slot),
      status: 'idle',
      message: '',
      diagnostics: [],
      serial: '',
      unresponsive: false,
    })),
    activeTab: 0,
    panelOpen: false,
    toolchain: { phase: 'cold', done: 0, total: 0 },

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
      const { source } = get().slots[slot]!;
      programRuntime.stop(slot);
      patch(slot, { status: 'compiling', message: '', diagnostics: [], unresponsive: false });
      const result = await compilerClient.compile(source);
      set({ toolchain: { ...get().toolchain, phase: 'ready' } });
      if (!result.ok || !result.wasm) {
        const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
        patch(slot, {
          status: 'error',
          diagnostics: result.diagnostics,
          message: `${errors} error${errors === 1 ? '' : 's'}`,
        });
        return;
      }
      // Deploy the robot if it is on the bench.
      if (!useAppStore.getState().deployed[slot]) useAppStore.getState().setDeployed(slot, true);
      await programRuntime.start(slot, result.wasm);
      patch(slot, {
        status: 'running',
        diagnostics: result.diagnostics,
        message: `compiled in ${(result.durationMs / 1000).toFixed(1)} s`,
        serial: '',
      });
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
    setTimeout(() => void sketchStore.save(slot, source), 500),
  );
}

// Load saved sketches.
for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
  void sketchStore.load(slot).then((source) => {
    if (source !== null) patchSlot(slot, { source });
  });
}
