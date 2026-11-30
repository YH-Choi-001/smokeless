import type {
  FromSimMessage,
  MatchState,
  RefereeSnapshot,
  SimEvent,
  ToSimMessage,
} from '@rcj/protocol';

type EventsListener = (events: SimEvent[]) => void;
type ResponsivenessListener = (slot: number, unresponsive: boolean) => void;
type MatchListener = (state: MatchState | null, referee: RefereeSnapshot | null) => void;

/**
 * Main-thread handle to the sim worker. Snapshots are kept in plain fields (not React state)
 * so the renderer can read them every frame without re-rendering.
 */
class SimClient {
  latest: Float32Array | null = null;
  previous: Float32Array | null = null;
  /** performance.now() when `latest` arrived. */
  latestAt = 0;
  /** Typical interval between snapshots (ms), for interpolation. */
  interval = 1000 / 60;

  private readonly worker: Worker;
  private readonly listeners = new Set<EventsListener>();
  private readonly responsivenessListeners = new Set<ResponsivenessListener>();
  private readonly matchListeners = new Set<MatchListener>();

  constructor() {
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromSimMessage>) => this.receive(e.data);
  }

  send(msg: ToSimMessage): void {
    this.worker.postMessage(msg);
  }

  onEvents(listener: EventsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onMatch(listener: MatchListener): () => void {
    this.matchListeners.add(listener);
    return () => this.matchListeners.delete(listener);
  }

  onProgramResponsiveness(listener: ResponsivenessListener): () => void {
    this.responsivenessListeners.add(listener);
    return () => this.responsivenessListeners.delete(listener);
  }

  private receive(msg: FromSimMessage): void {
    switch (msg.type) {
      case 'snapshot': {
        const now = performance.now();
        if (this.latestAt > 0) this.interval = 0.8 * this.interval + 0.2 * (now - this.latestAt);
        this.previous = this.latest;
        this.latest = msg.buffer;
        this.latestAt = now;
        break;
      }
      case 'events':
        for (const l of this.listeners) l(msg.events);
        break;
      case 'ready':
        this.previous = null;
        this.latest = null;
        break;
      case 'match':
        for (const l of this.matchListeners) l(msg.state, msg.referee);
        break;
      case 'programResponsiveness':
        for (const l of this.responsivenessListeners) l(msg.slot, msg.unresponsive);
        break;
      case 'error':
        console.error('[sim worker]', msg.message);
        break;
    }
  }
}

export const simClient = new SimClient();

// Exposed for Playwright tests: dev builds, or production builds made with VITE_E2E_HOOKS=1.
if (import.meta.env.DEV || import.meta.env.VITE_E2E_HOOKS === '1') {
  (window as unknown as { __rcjSim: SimClient }).__rcjSim = simClient;
}
