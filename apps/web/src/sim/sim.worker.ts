import type {
  FromSimMessage,
  GoalColor,
  HumanCall,
  MatchCommand,
  MatchEvent,
  MatchState,
  RefereeMode,
  SimEvent,
  ToSimMessage,
} from '@rcj/protocol';
import { IDLE_COMMAND } from '@rcj/protocol';
import {
  applyHumanCall,
  attackYaw,
  initialMatchState,
  initialRefereeState,
  kickoffPlacements,
  reduceMatch,
  refereeOnHumanGoal,
  refereeOnKickoff,
  stepReferee,
  type RefereeOutput,
  type RefereeRobot,
  type RefereeState,
  type RefereeView,
} from '@rcj/referee';
import { RobotState, SabSimEndpoint } from '@rcj/robot-runtime';
import { SimWorld, applyActuatorFrame, writeSensorFrame } from '@rcj/sim-core';

/**
 * Authoritative simulation loop (CLAUDE.md §2). Steps the fixed-timestep world to keep up
 * with wall-clock time × speed, in lockstep with any attached robot programs, and posts
 * snapshots at ~60 Hz.
 */

// Minimal typing of the dedicated-worker scope (the app's tsconfig uses the DOM lib).
interface WorkerScope {
  postMessage(message: FromSimMessage, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToSimMessage>) => void) | null;
}
const scope = self as unknown as WorkerScope;

const SNAPSHOT_INTERVAL_MS = 1000 / 60;
/** Never try to catch up more than this much sim time per tick (avoids a spiral of death). */
const MAX_BACKLOG_S = 0.1;
/** Wall-clock budget for a program to reach its next host call before it is flagged. */
const PROGRAM_BUDGET_MS = 200;
const PROGRAM_STARTUP_BUDGET_MS = 3000;

interface AttachedProgram {
  endpoint: SabSimEndpoint;
  /** Flagged unresponsive: the sim stops waiting for it until it yields again. */
  stalled: boolean;
}

let world: SimWorld | null = null;
let running = true;
let speed = 1;
let accumulator = 0;
let lastTick = performance.now();
let lastPost = 0;
let pendingEvents: SimEvent[] = [];
const programs = new Map<number, AttachedProgram>();

/** Competition mode: the match (null in development mode) and whether team robots are halted. */
let match: MatchState | null = null;
let robotsHalted = false;
let matchPosts = 0;

/** Referee (competition mode). CLAUDE.md R6: automatic, or the human is the only referee. */
let refereeMode: RefereeMode = 'auto';
let referee: RefereeState | null = null;
/** Auto mode blows the whistle itself this long after a kick-off placement (ASSUMPTION A29). */
const AUTO_WHISTLE_DELAY_S = 2;
let kickoffWaitS = 0;
/** Log entries sent to the UI (the full log stays in the referee state for the match record). */
const LOG_TO_UI = 60;

function post(msg: FromSimMessage, transfer: Transferable[] = []): void {
  scope.postMessage(msg, transfer);
}

function postSnapshot(): void {
  if (!world) return;
  const buffer = world.writeSnapshot();
  post({ type: 'snapshot', buffer }, [buffer.buffer]);
  if (pendingEvents.length > 0) {
    post({ type: 'events', events: pendingEvents });
    pendingEvents = [];
  }
}

/** Waits for every attached program to issue its commands for the coming step. */
function syncProgramsBeforeStep(w: SimWorld): void {
  const t = w.simTimeUs;
  for (const [slot, p] of programs) {
    const budget = p.stalled
      ? 0
      : p.endpoint.state === RobotState.STARTING
        ? PROGRAM_STARTUP_BUDGET_MS
        : PROGRAM_BUDGET_MS;
    const result = p.endpoint.waitUntilReady(t, budget);
    if (result === 'timeout' && !p.stalled) {
      p.stalled = true;
      post({ type: 'programResponsiveness', slot, unresponsive: true });
    } else if (result === 'ready' && p.stalled) {
      p.stalled = false;
      post({ type: 'programResponsiveness', slot, unresponsive: false });
    }
    if (result === 'finished') w.setRobotCommand(slot, IDLE_COMMAND);
    else applyActuatorFrame(w, slot, p.endpoint.actuators);
  }
}

function publishToPrograms(w: SimWorld): void {
  for (const [slot, p] of programs) {
    writeSensorFrame(w, slot, p.endpoint.sensors);
    p.endpoint.publish(w.simTimeUs);
  }
}

function stepWorld(n: number): void {
  if (!world) return;
  for (let i = 0; i < n; i++) {
    syncProgramsBeforeStep(world);
    haltTeamRobots(world);
    const events = world.step();
    if (events.length > 0) pendingEvents.push(...events);
    publishToPrograms(world);
    if (match) {
      runReferee(events);
      dispatchMatch({ type: 'tick', dtS: world.dt });
      autoWhistle(world.dt);
    }
  }
}

// ---- Match (competition mode) ------------------------------------------------------------

/** Outside play, robots are stopped (R2018 §1.3 / 2026 §2.3: halted until the whistle). */
function haltTeamRobots(w: SimWorld): void {
  if (!match || !robotsHalted) return;
  match.config.teams.forEach((team, slot) => {
    if (team) w.setRobotCommand(slot, IDLE_COMMAND);
  });
}

function dispatchMatch(event: MatchEvent): void {
  if (!match || !world) return;
  const before = match.phase;
  const step = reduceMatch(match, event, world.config.ruleSet);
  match = step.state;
  if (event.type === 'reset') referee = initialRefereeState(refereeMode, world.simTime);
  for (const c of step.commands) applyMatchCommand(c);
  if (before !== 'playing' && match.phase === 'playing' && referee) {
    // Lack-of-progress timing starts at the whistle.
    const b = world.ballPosition();
    referee = { ...referee, ballAnchor: { x: b.x, z: b.z, t: world.simTime } };
  }
  if (match.phase !== before || event.type !== 'tick') postMatch();
}

/** Auto mode: no human intervenes, so the referee blows the kick-off whistle itself. */
function autoWhistle(dt: number): void {
  if (!match || match.phase !== 'kickoff' || refereeMode !== 'auto') {
    kickoffWaitS = 0;
    return;
  }
  kickoffWaitS += dt;
  if (kickoffWaitS >= AUTO_WHISTLE_DELAY_S) dispatchMatch({ type: 'whistle' });
}

function refereeView(goalTouches: GoalColor[]): RefereeView | null {
  if (!world || !match || !referee) return null;
  const b = world.ballPosition();
  const robots: RefereeRobot[] = [];
  match.config.teams.forEach((team, slot) => {
    if (!team) return;
    const pose = world!.robotPose(slot);
    const penalty = referee!.penalties.find((p) => p.slot === slot);
    const p = programs.get(slot);
    robots.push({
      slot,
      team,
      onField: !!pose,
      x: pose?.x ?? penalty?.removedAt.x ?? 0,
      z: pose?.z ?? penalty?.removedAt.z ?? 0,
      yaw: pose?.yaw ?? 0,
      programDead: !p || p.stalled || p.endpoint.state === RobotState.FINISHED,
    });
  });
  return {
    t: world.simTime,
    spec: world.field.spec,
    ruleSet: world.config.ruleSet,
    penaltyDurationS: match.config.penaltyDurationS,
    ball: { x: b.x, z: b.z, radius: world.ballRadius },
    robots,
    goalTouches,
  };
}

function runReferee(events: SimEvent[]): void {
  if (!match || match.phase !== 'playing' || !referee) return;
  const goals = events.flatMap((e) => (e.kind === 'ballTouchedGoalBack' ? [e.goal] : []));
  const view = refereeView(goals);
  if (view) applyRefereeOutput(stepReferee(view, referee, match));
}

/**
 * stepReferee copies the penalty list on every step (cloneState), but replaces entries rather
 * than mutating them: compare entries, or every physics step would post the match to the UI.
 */
function samePenalties(a: RefereeState['penalties'], b: RefereeState['penalties']): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}

function applyRefereeOutput(out: RefereeOutput): void {
  if (!world) return;
  const changed =
    !referee ||
    out.state.log.length !== referee.log.length ||
    !samePenalties(out.state.penalties, referee.penalties) ||
    out.state.lackOfProgressDueAt !== referee.lackOfProgressDueAt;
  referee = out.state;
  for (const c of out.commands) {
    switch (c.kind) {
      case 'removeRobot':
        world.benchRobot(c.slot); // its program keeps running off the field
        break;
      case 'placeRobot':
        world.deployRobot(c.slot, c.pose);
        break;
      case 'placeBall':
        world.placeBall(c.x, c.z);
        break;
    }
  }
  for (const e of out.matchEvents) dispatchMatch(e);
  if (changed) postMatch();
}

function humanCall(call: HumanCall): void {
  if (!match || !referee || match.phase === 'setup' || match.phase === 'finished') return;
  const view = refereeView([]);
  if (view) applyRefereeOutput(applyHumanCall(view, referee, match, call));
}

function applyMatchCommand(c: MatchCommand): void {
  if (!world || !match) return;
  switch (c.kind) {
    case 'haltRobots':
      robotsHalted = true;
      return;
    case 'releaseRobots':
      robotsHalted = false;
      return;
    case 'placeForKickoff':
      // Penalised robots return at a kick-off (R2018 §1.3, 2026 §2.3.6).
      if (referee) referee = refereeOnKickoff(referee, world.simTime, match, world.config.ruleSet);
      kickoffWaitS = 0;
      // Ball on the centre spot; robots on their own half (R2018 §1.3, 2026 §2.3).
      world.resetBall();
      for (const { slot, pose } of kickoffPlacements(world.field.spec, match))
        world.deployRobot(slot, pose);
      return;
    case 'zeroGyros':
      // Every kick-off (owner requirement): heading 0 = facing the goal the robot's team attacks.
      match.config.teams.forEach((team, slot) => {
        if (team) world!.resetRobotGyro(slot, attackYaw(world!.field.spec, match!, team));
      });
      return;
  }
}

function postMatch(): void {
  post({
    type: 'match',
    state: match,
    referee: referee
      ? {
          mode: referee.mode,
          penalties: referee.penalties,
          lackOfProgressDueAt: referee.lackOfProgressDueAt,
          // The full log at full time, for the match record.
          log: match?.phase === 'finished' ? referee.log : referee.log.slice(-LOG_TO_UI),
        }
      : null,
  });
}

function tick(): void {
  const now = performance.now();
  const elapsed = Math.min((now - lastTick) / 1000, MAX_BACKLOG_S);
  lastTick = now;
  if (world && running) {
    accumulator += elapsed * speed;
    const n = Math.floor(accumulator / world.dt);
    accumulator -= n * world.dt;
    stepWorld(n);
  }
  if (now - lastPost >= SNAPSHOT_INTERVAL_MS) {
    lastPost = now;
    postSnapshot();
    if (match && ++matchPosts % 6 === 0) postMatch(); // ~10 Hz clock updates
  }
}

function detachAll(): void {
  for (const p of programs.values()) p.endpoint.requestStop();
  programs.clear();
}

async function handle(msg: ToSimMessage): Promise<void> {
  switch (msg.type) {
    case 'init': {
      const next = await SimWorld.create(msg.config, msg.robots);
      // A new world restarts time at 0; running programs are restarted by the main thread.
      detachAll();
      world?.dispose();
      world = next;
      accumulator = 0;
      pendingEvents = [];
      if (match) {
        // A new world (field, ball or rule set changed) starts a new match.
        match = initialMatchState(match.config);
        referee = initialRefereeState(refereeMode, 0);
        robotsHalted = true;
      }
      post({ type: 'ready', config: msg.config });
      postMatch();
      postSnapshot();
      return;
    }
    case 'setRunning':
      running = msg.running;
      return;
    case 'setSpeed':
      speed = msg.speed;
      return;
    case 'step':
      stepWorld(msg.steps);
      postSnapshot();
      return;
    case 'resetBall':
      world?.resetBall();
      return;
    case 'placeBall':
      world?.placeBall(msg.x, msg.z);
      return;
    case 'setBallVelocity':
      world?.setBallVelocity(msg.vx, msg.vz);
      return;
    case 'deployRobot':
      world?.deployRobot(msg.slot, msg.pose);
      return;
    case 'benchRobot':
      world?.benchRobot(msg.slot);
      return;
    case 'placeRobot':
      world?.placeRobot(msg.slot, msg.pose);
      return;
    case 'setRobotCommand':
      // A running program owns its robot's actuators.
      if (!programs.has(msg.slot)) world?.setRobotCommand(msg.slot, msg.command);
      return;
    case 'clearGyroDrift':
      world?.clearRobotGyroDrift(msg.slot);
      return;
    case 'attachProgram': {
      programs.get(msg.slot)?.endpoint.requestStop();
      const endpoint = new SabSimEndpoint(msg.sab);
      programs.set(msg.slot, { endpoint, stalled: false });
      if (world) {
        // The robot powers on with its program: the MPU zeroes its yaw here. In a match the
        // heading is zeroed facing the opponent at every kick-off instead (zeroGyros), and
        // restarting a program on the whistle keeps that zero.
        if (!match || match.phase === 'setup') world.resetRobotGyro(msg.slot);
        writeSensorFrame(world, msg.slot, endpoint.sensors);
        endpoint.publish(world.simTimeUs);
      }
      return;
    }
    case 'setMatch':
      match = msg.config ? initialMatchState(msg.config) : null;
      referee = match ? initialRefereeState(refereeMode, world?.simTime ?? 0) : null;
      robotsHalted = !!match;
      postMatch();
      return;
    case 'setRefereeMode':
      refereeMode = msg.mode;
      if (referee) referee = { ...referee, mode: msg.mode };
      postMatch();
      return;
    case 'refereeCall':
      humanCall(msg.call);
      return;
    case 'matchEvent':
      // A goal from the panel is a referee decision too (match record, replay markers).
      if (msg.event.type === 'goal' && match && referee && world) {
        referee = refereeOnHumanGoal(
          referee,
          world.simTime,
          match,
          msg.event.team,
          world.config.ruleSet,
        );
      }
      dispatchMatch(msg.event);
      return;
    case 'detachProgram': {
      programs.get(msg.slot)?.endpoint.requestStop();
      programs.delete(msg.slot);
      world?.setRobotCommand(msg.slot, IDLE_COMMAND);
      return;
    }
  }
}

// Messages are handled strictly in order, even though `init` is asynchronous.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e: MessageEvent<ToSimMessage>) => {
  const msg = e.data;
  queue = queue
    .then(() => handle(msg))
    .catch((err: unknown) => {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) }, []);
    });
};

setInterval(tick, 4);
