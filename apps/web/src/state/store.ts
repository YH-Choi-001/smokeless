import {
  defaultSimConfig,
  type BallType,
  type FieldEdition,
  type SimConfig,
  type SimEvent,
} from '@rcj/protocol';
import { create } from 'zustand';
import { simClient } from '../sim/simClient';

export type ViewMode = '2d' | '3d';

export interface LoggedEvent {
  id: number;
  event: SimEvent;
}

interface AppState {
  config: SimConfig;
  view: ViewMode;
  running: boolean;
  speed: number;
  shotSpeed: number;
  events: LoggedEvent[];
  setFieldEdition(edition: FieldEdition): void;
  setBallType(ball: BallType): void;
  setView(view: ViewMode): void;
  setRunning(running: boolean): void;
  setSpeed(speed: number): void;
  setShotSpeed(speed: number): void;
  logEvents(events: SimEvent[]): void;
  clearEvents(): void;
}

let nextEventId = 1;
const MAX_LOG = 50;

export const useAppStore = create<AppState>()((set, get) => {
  const reinit = (config: SimConfig) => {
    set({ config, events: [] });
    simClient.send({ type: 'init', config });
  };
  return {
    config: defaultSimConfig({ fieldEdition: '2026' }),
    view: '3d',
    running: true,
    speed: 1,
    shotSpeed: 2,
    events: [],
    // Phase 1 has no referee yet; the rule set follows the field edition (CLAUDE.md R9).
    setFieldEdition: (edition) =>
      reinit({ ...get().config, fieldEdition: edition, ruleSet: edition }),
    setBallType: (ballType) => reinit({ ...get().config, ballType }),
    setView: (view) => set({ view }),
    setRunning: (running) => {
      set({ running });
      simClient.send({ type: 'setRunning', running });
    },
    setSpeed: (speed) => {
      set({ speed });
      simClient.send({ type: 'setSpeed', speed });
    },
    setShotSpeed: (shotSpeed) => set({ shotSpeed }),
    logEvents: (events) =>
      set((s) => ({
        events: [...events.map((event) => ({ id: nextEventId++, event })), ...s.events].slice(
          0,
          MAX_LOG,
        ),
      })),
    clearEvents: () => set({ events: [] }),
  };
});

// Start the worker with the initial config and route its events into the log.
simClient.send({ type: 'init', config: useAppStore.getState().config });
simClient.onEvents((events) => useAppStore.getState().logEvents(events));
