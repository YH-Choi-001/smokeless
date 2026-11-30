import {
  IDLE_COMMAND,
  ROBOT_SLOTS,
  defaultMatchConfig,
  defaultSimConfig,
  type BallType,
  type FieldEdition,
  type MatchConfig,
  type MatchEvent,
  type HumanCall,
  type MatchState,
  type RefereeMode,
  type RefereeSnapshot,
  type RobotPlacement,
  type RobotPose,
  type RuleSet,
  type SimConfig,
  type SimEvent,
  type Team,
} from '@rcj/protocol';
import { create } from 'zustand';
import { programRuntime } from '../programs/programRuntime';
import { simClient } from '../sim/simClient';

export type ViewMode = '2d' | '3d';

/** CLAUDE.md R5: one field, development or competition mode. */
export type AppMode = 'development' | 'competition';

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
  mode: AppMode;
  matchConfig: MatchConfig;
  /** Latest match state from the sim worker (null in development mode). */
  match: MatchState | null;
  /** Message about the last whistle (e.g. robots without a compiled program). */
  matchNotice: string;
  refereeMode: RefereeMode;
  /** Latest referee state from the sim worker (penalties, decision log). */
  referee: RefereeSnapshot | null;
  setRefereeMode(mode: RefereeMode): void;
  /** A call by the human referee (human mode). */
  refereeCall(call: HumanCall): void;
  setShowSensors(show: boolean): void;
  /** Applies an imported workspace's setup: rebuilds the world; programs stop. */
  applySetup(setup: {
    mode: AppMode;
    config: SimConfig;
    matchConfig: MatchConfig;
    refereeMode: RefereeMode;
    deployed: boolean[];
  }): void;
  setMode(mode: AppMode): void;
  setTeam(slot: number, team: Team | null): void;
  updateMatchConfig(patch: Partial<MatchConfig>): void;
  matchEvent(event: MatchEvent): void;
  setRuleSet(ruleSet: RuleSet): void;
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
    // Paused until every robot on the field runs compiled code (compile gate, programStore).
    running: false,
    speed: 1,
    shotSpeed: 2,
    events: [],
    deployed: Array.from({ length: ROBOT_SLOTS }, (_, i) => i === 0),
    selectedSlot: 0,
    driveSpeed: 150,
    showSensors: true,
    mode: 'development',
    matchConfig: defaultMatchConfig(),
    match: null,
    matchNotice: '',
    refereeMode: 'auto',
    referee: null,
    setRefereeMode: (refereeMode) => {
      set({ refereeMode });
      simClient.send({ type: 'setRefereeMode', mode: refereeMode });
    },
    refereeCall: (call) => simClient.send({ type: 'refereeCall', call }),
    setShowSensors: (showSensors) => set({ showSensors }),

    applySetup: ({ mode, config, matchConfig, refereeMode, deployed: given }) => {
      programRuntime.stopAll();
      // In a match the robots on the field are exactly the team members.
      const deployed =
        mode === 'competition'
          ? matchConfig.teams.map((t) => t !== null)
          : given.slice(0, ROBOT_SLOTS);
      set({
        mode,
        config,
        matchConfig,
        refereeMode,
        deployed,
        match: null,
        referee: null,
        events: [],
        matchNotice: '',
      });
      simClient.send({ type: 'init', config, robots: placements(deployed) });
      simClient.send({ type: 'setMatch', config: mode === 'competition' ? matchConfig : null });
      simClient.send({ type: 'setRefereeMode', mode: refereeMode });
    },

    setMode: (mode) => {
      if (mode === get().mode) return;
      programRuntime.stopAll();
      if (mode === 'competition') {
        // Start from the robots already on the field: R1–R2 home, R3–R4 away.
        const teams = get().deployed.map((d, slot): Team | null =>
          d ? (slot < 2 ? 'home' : 'away') : null,
        );
        const matchConfig = { ...get().matchConfig, teams };
        set({ mode, matchConfig, matchNotice: '' });
        simClient.send({ type: 'setMatch', config: matchConfig });
      } else {
        set({ mode, match: null, matchNotice: '' });
        simClient.send({ type: 'setMatch', config: null });
      }
    },

    setTeam: (slot, team) => {
      const teams = get().matchConfig.teams.map((t, i) => (i === slot ? team : t));
      if (get().deployed[slot] !== (team !== null)) get().setDeployed(slot, team !== null);
      get().updateMatchConfig({ teams });
    },

    updateMatchConfig: (patch) => {
      const phase = get().match?.phase;
      if (phase && phase !== 'setup') return; // setup is fixed once the match has started
      const matchConfig = { ...get().matchConfig, ...patch };
      set({ matchConfig });
      if (get().mode === 'competition') simClient.send({ type: 'setMatch', config: matchConfig });
    },

    matchEvent: (event) => simClient.send({ type: 'matchEvent', event }),

    setRuleSet: (ruleSet) => reinit({ ...get().config, ruleSet }),
    // The rule set follows the field edition by default (CLAUDE.md R9); it can be changed after.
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
  const { config, deployed, running } = useAppStore.getState();
  simClient.send({ type: 'init', config, robots: placements(deployed) });
  simClient.send({ type: 'setRunning', running });
}
simClient.onEvents((events) => useAppStore.getState().logEvents(events));

// Mirror the match and stop team programs whenever play stops (goal, half-time, full time).
// Mirror the match. Team programs (re)start whenever play starts (the whistle, by a button or by
// the automatic referee: R2018 §1.3, 2026 §2.3.5) and stop whenever play stops.
simClient.onMatch((match, referee) => {
  const { match: prev, matchConfig } = useAppStore.getState();
  useAppStore.setState({ match, referee });
  const wasPlaying = prev?.phase === 'playing';
  const isPlaying = match?.phase === 'playing';
  if (!wasPlaying && isPlaying) {
    const missing: string[] = [];
    matchConfig.teams.forEach((team, slot) => {
      if (!team) return;
      if (programRuntime.hasProgram(slot)) programRuntime.runLast(slot);
      else missing.push(`R${slot + 1}`);
    });
    useAppStore.setState({
      matchNotice: missing.length
        ? `${missing.join(', ')} ha${missing.length === 1 ? 's' : 've'} no compiled program and will stand still`
        : '',
    });
  }
  if (wasPlaying && !isPlaying) {
    matchConfig.teams.forEach((team, slot) => {
      if (team) programRuntime.stop(slot);
    });
  }
  if (prev?.phase !== 'finished' && match?.phase === 'finished' && referee) {
    matchFinishedListener?.(match, referee);
  }
});

/** Set by the match-record module (avoids an import cycle with the program store). */
let matchFinishedListener: ((match: MatchState, referee: RefereeSnapshot) => void) | null = null;
export function onMatchFinished(
  listener: (match: MatchState, referee: RefereeSnapshot) => void,
): void {
  matchFinishedListener = listener;
}
