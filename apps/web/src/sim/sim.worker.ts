import type { FromSimMessage, SimEvent, ToSimMessage } from '@rcj/protocol';
import { SimWorld } from '@rcj/sim-core';

/**
 * Authoritative simulation loop (CLAUDE.md §2). Steps the fixed-timestep world to keep up
 * with wall-clock time × speed, and posts snapshots at ~60 Hz.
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

let world: SimWorld | null = null;
let running = true;
let speed = 1;
let accumulator = 0;
let lastTick = performance.now();
let lastPost = 0;
let pendingEvents: SimEvent[] = [];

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

function stepWorld(n: number): void {
  if (!world) return;
  for (let i = 0; i < n; i++) {
    const events = world.step();
    if (events.length > 0) pendingEvents.push(...events);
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

async function handle(msg: ToSimMessage): Promise<void> {
  switch (msg.type) {
    case 'init': {
      const next = await SimWorld.create(msg.config, msg.robots);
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
      world?.setRobotCommand(msg.slot, msg.command);
      return;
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
