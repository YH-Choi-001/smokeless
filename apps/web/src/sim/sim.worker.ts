import type { FromSimMessage, SimEvent, ToSimMessage } from '@rcj/protocol';
import { IDLE_COMMAND } from '@rcj/protocol';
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
    const events = world.step();
    if (events.length > 0) pendingEvents.push(...events);
    publishToPrograms(world);
  }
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
      post({ type: 'ready', config: msg.config });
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
    case 'attachProgram': {
      programs.get(msg.slot)?.endpoint.requestStop();
      const endpoint = new SabSimEndpoint(msg.sab);
      programs.set(msg.slot, { endpoint, stalled: false });
      if (world) {
        // The robot powers on with its program: the MPU zeroes its yaw here.
        world.resetRobotGyro(msg.slot);
        writeSensorFrame(world, msg.slot, endpoint.sensors);
        endpoint.publish(world.simTimeUs);
      }
      return;
    }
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
