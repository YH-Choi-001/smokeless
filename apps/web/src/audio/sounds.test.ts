import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A speech engine that only does what the test tells it to (Chrome may never fire `end`). */
class FakeUtterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  voice: unknown = null;
  lang = '';
  rate = 1;
  volume = 1;
  constructor(readonly text: string) {}
}

const engine = {
  spoken: [] as FakeUtterance[],
  cancels: 0,
  speaking: false,
  pending: false,
  getVoices: () => [],
  addEventListener: () => undefined,
  speak(u: FakeUtterance) {
    this.spoken.push(u);
    this.speaking = true;
  },
  cancel() {
    this.cancels++;
    this.speaking = false;
  },
};

async function load() {
  vi.resetModules();
  return import('./sounds');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  engine.spoken = [];
  engine.cancels = 0;
  engine.speaking = false;
  vi.stubGlobal('speechSynthesis', engine);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const texts = () => engine.spoken.map((u) => u.text);

describe('referee speech queue', () => {
  it('speaks calls one after another as each ends', async () => {
    const { speak } = await load();
    speak('Pushing', 1);
    speak('Number 2 out', 1);
    expect(texts()).toEqual(['Pushing']);
    engine.speaking = false;
    engine.spoken[0]!.onend!();
    expect(texts()).toEqual(['Pushing', 'Number 2 out']);
  });

  it('keeps going when the engine never reports the end of a call', async () => {
    const { speak, speechTimeoutMs } = await load();
    speak('Lack of progress', 1);
    speak('Number 1 out', 1);
    expect(texts()).toEqual(['Lack of progress']);
    vi.advanceTimersByTime(speechTimeoutMs('Lack of progress', 1.1) + 1);
    // The stuck utterance is cancelled and the next call is spoken.
    expect(texts()).toEqual(['Lack of progress', 'Number 1 out']);
    expect(engine.cancels).toBe(1);
    // Later calls still get through.
    vi.advanceTimersByTime(speechTimeoutMs('Number 1 out', 1.1) + 1);
    speak('Pushing', 1);
    expect(texts()).toEqual(['Lack of progress', 'Number 1 out', 'Pushing']);
  });

  it('moves on once when both end and error fire', async () => {
    const { speak } = await load();
    speak('a', 1);
    speak('b', 1);
    speak('c', 1);
    const first = engine.spoken[0]!;
    first.onerror!();
    first.onend!();
    expect(texts()).toEqual(['a', 'b']);
  });

  it('drops calls that waited too long behind a long one', async () => {
    const { speak, speechTimeoutMs } = await load();
    const long = 'Robot 3, multiple defence, robot 4, multiple defence';
    expect(speechTimeoutMs(long, 1.1)).toBeGreaterThan(4500); // no watchdog in this test
    speak(long, 1);
    speak('Number 2 out', 1);
    vi.advanceTimersByTime(4500);
    engine.speaking = false;
    engine.spoken[0]!.onend!();
    expect(texts()).toEqual([long]);
  });
});
