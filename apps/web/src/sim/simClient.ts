import type { FromSimMessage, SimEvent, ToSimMessage } from '@rcj/protocol';

type EventsListener = (events: SimEvent[]) => void;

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
      case 'error':
        console.error('[sim worker]', msg.message);
        break;
    }
  }
}

export const simClient = new SimClient();

// Exposed for Playwright tests in development builds only.
if (import.meta.env.DEV) {
  (window as unknown as { __rcjSim: SimClient }).__rcjSim = simClient;
}
