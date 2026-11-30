import {
  IDLE_COMMAND,
  ROBOT_SLOTS,
  defaultSimConfig,
  type BallType,
  type FieldEdition,
  type RobotPlacement,
  type RobotPose,
  type SimConfig,
  type SimEvent,
} from '@rcj/protocol';
import { create } from 'zustand';
import { programRuntime } from '../programs/programRuntime';
import { simClient } from '../sim/simClient';

export type ViewMode = '2d' | '3d';

export interface LoggedEvent {
  id: number;
  event: SimEvent;
}

/** Default kick-off-like positions: slots 0–1 face +X, slots 2–3 face −X. */
export const DEFAULT_POSES: RobotPose[] = [
  { x: -0.35, z: -0.25, yaw: 0 },
  { x: -0.35, z: 0.25, yaw: 0 },
  { x: 0.35, z: -0.25, yaw: Math.PI },
  { x: 0.35, z: 0.25, yaw: Math.PI },
];

interface AppState {
  config: SimConfig;
  view: ViewMode;
  running: boolean;
  speed: number;
  shotSpeed: number;
  events: LoggedEvent[];
  /** Which robot slots are deployed on the field (CLAUDE.md R3). */
  deployed: boolean[];
  /** Slot driven by the keyboard test driver. */
  selectedSlot: number;
  /** Keyboard drive speed in motor units (0–255). */
  driveSpeed: number;
  /** Draw the selected robot's sensor overlay. */
  showSensors: boolean;
  setShowSensors(show: boolean): void;
  setFieldEdition(edition: FieldEdition): void;
  setBallType(ball: BallType): void;
  setView(view: ViewMode): void;
  setRunning(running: boolean): void;
  setSpeed(speed: number): void;
  setShotSpeed(speed: number): void;
  setDeployed(slot: number, deployed: boolean): void;
  selectSlot(slot: number): void;
  setDriveSpeed(speed: number): void;
  resetRobots(): void;
  logEvents(events: SimEvent[]): void;
  clearEvents(): void;
}

let nextEventId = 1;
const MAX_LOG = 50;

function placements(deployed: boolean[]): RobotPlacement[] {
  return deployed.flatMap((d, slot) => (d ? [{ slot, pose: DEFAULT_POSES[slot]! }] : []));
}

export const useAppStore = create<AppState>()((set, get) => {
  const reinit = (config: SimConfig) => {
    set({ config, events: [] });
    simClient.send({ type: 'init', config, robots: placements(get().deployed) });
    // The new world starts at t = 0; running programs restart on it.
    programRuntime.restartAll();
  };
  return {
    config: defaultSimConfig({ fieldEdition: '2026' }),
    view: '3d',
    running: true,
    speed: 1,
    shotSpeed: 2,
    events: [],
    deployed: Array.from({ length: ROBOT_SLOTS }, (_, i) => i === 0),
    selectedSlot: 0,
    driveSpeed: 150,
    showSensors: true,
    setShowSensors: (showSensors) => set({ showSensors }),
    // No referee yet; the rule set follows the field edition (CLAUDE.md R9).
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
    setDeployed: (slot, on) => {
      const deployed = get().deployed.map((d, i) => (i === slot ? on : d));
      set({ deployed });
      if (on) simClient.send({ type: 'deployRobot', slot, pose: DEFAULT_POSES[slot]! });
      else {
        programRuntime.stop(slot);
        simClient.send({ type: 'benchRobot', slot });
      }
    },
    selectSlot: (selectedSlot) => {
      // Stop the previously driven robot so it does not keep its last command.
      const prev = get().selectedSlot;
      if (prev !== selectedSlot)
        simClient.send({ type: 'setRobotCommand', slot: prev, command: IDLE_COMMAND });
      set({ selectedSlot });
    },
    setDriveSpeed: (driveSpeed) => set({ driveSpeed }),
    resetRobots: () => {
      get().deployed.forEach((d, slot) => {
        if (!d) return;
        simClient.send({ type: 'setRobotCommand', slot, command: IDLE_COMMAND });
        simClient.send({ type: 'placeRobot', slot, pose: DEFAULT_POSES[slot]! });
      });
    },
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
{
  const { config, deployed } = useAppStore.getState();
  simClient.send({ type: 'init', config, robots: placements(deployed) });
}
simClient.onEvents((events) => useAppStore.getState().logEvents(events));
