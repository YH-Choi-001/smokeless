import type { Whistle } from './cues';

/**
 * Referee sounds made in the browser: whistles synthesized with Web Audio, calls spoken with
 * the Web Speech API (preferring on-device voices). No audio files, no server (CLAUDE.md R10).
 * Both degrade to silence where the browser lacks them.
 */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  return ctx;
}

/** Browsers start audio suspended until a user gesture; call from one (any click will do). */
export function unlockAudio(): void {
  void audio()?.resume();
}

/** Blasts (seconds) per pattern, with 0.12 s gaps. */
const PATTERNS: Record<Whistle, number[]> = {
  start: [0.45],
  goal: [1.3],
  halftime: [0.22, 0.22, 0.9],
  fulltime: [0.22, 0.22, 1.4],
};

let noise: AudioBuffer | null = null;

/** A pea whistle: a ~3 kHz tone warbled by the rattling pea, plus breath noise. */
export function playWhistle(pattern: Whistle, volume: number): void {
  const ac = audio();
  if (!ac || volume <= 0) return;
  scheduleWhistle(ac, pattern, volume, ac.currentTime + 0.02);
}

/** Schedules a whistle pattern on any audio context (an OfflineAudioContext renders it). */
export function scheduleWhistle(
  ac: BaseAudioContext,
  pattern: Whistle,
  volume: number,
  start: number,
): void {
  if (!noise || noise.sampleRate !== ac.sampleRate) {
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  let t = start;
  for (const length of PATTERNS[pattern]) {
    blast(ac, noise, t, length, volume);
    t += length + 0.12;
  }
}

function blast(
  ac: BaseAudioContext,
  noiseBuffer: AudioBuffer,
  t0: number,
  length: number,
  volume: number,
) {
  const t1 = t0 + length;
  const out = ac.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(0.25 * volume, t0 + 0.02);
  out.gain.setValueAtTime(0.25 * volume, t1 - 0.05);
  out.gain.linearRampToValueAtTime(0, t1);
  out.connect(ac.destination);

  // Tone with the pea's frequency warble and amplitude flutter (~45 Hz).
  const tone = ac.createOscillator();
  tone.type = 'triangle';
  tone.frequency.value = 3100;
  const pea = ac.createOscillator();
  pea.frequency.value = 45;
  const peaDepth = ac.createGain();
  peaDepth.gain.value = 180;
  pea.connect(peaDepth).connect(tone.frequency);
  const flutter = ac.createGain();
  flutter.gain.value = 0.75;
  const flutterDepth = ac.createGain();
  flutterDepth.gain.value = 0.25;
  pea.connect(flutterDepth).connect(flutter.gain);
  tone.connect(flutter).connect(out);

  // Breath: band-passed noise around the tone.
  const breath = ac.createBufferSource();
  breath.buffer = noiseBuffer;
  breath.loop = true;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 3100;
  band.Q.value = 3;
  const breathLevel = ac.createGain();
  breathLevel.gain.value = 0.35;
  breath.connect(band).connect(breathLevel).connect(out);

  for (const src of [tone, pea, breath]) {
    src.start(t0);
    src.stop(t1 + 0.02);
  }
}

// ---- speech -------------------------------------------------------------------------------

let voice: SpeechSynthesisVoice | null = null;

function pickVoice(): void {
  const voices = speechSynthesis.getVoices();
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  // On-device voices first: no text leaves the computer, and no network delay.
  voice =
    english.find((v) => v.localService && v.default) ??
    english.find((v) => v.localService) ??
    english[0] ??
    null;
}

if (typeof speechSynthesis !== 'undefined') {
  pickVoice();
  speechSynthesis.addEventListener('voiceschanged', pickVoice);
}

/**
 * Calls waiting to be spoken. Older ones are dropped so the referee never lags far behind: at
 * most two wait, and none for more than a few seconds.
 */
const queue: { text: string; tag: string | undefined; at: number; volume: number }[] = [];
const MAX_QUEUED = 2;
const MAX_WAIT_MS = 4000;

/** The utterance being spoken, and its watchdog. */
let current: SpeechSynthesisUtterance | null = null;
let watchdog: ReturnType<typeof setTimeout> | undefined;

/**
 * Longest a call may take before it counts as stuck (ms). Chrome sometimes never fires `end`
 * (or `error`) for an utterance; relying on the event alone silenced the referee for good.
 */
export function speechTimeoutMs(text: string, rate: number): number {
  return 1500 + (text.length * 150) / rate;
}

/** Queues a call; `tag` lets a group of calls (a countdown) be dropped with `dropQueued`. */
export function speak(text: string, volume: number, tag?: string): void {
  if (typeof speechSynthesis === 'undefined' || volume <= 0) return;
  queue.push({ text, tag, at: performance.now(), volume });
  while (queue.length > MAX_QUEUED) queue.shift();
  if (!current) speakNext();
}

const RATE = 1.1;

function speakNext(): void {
  clearTimeout(watchdog);
  current = null;
  const now = performance.now();
  while (queue.length > 0 && now - queue[0]!.at > MAX_WAIT_MS) queue.shift();
  const next = queue.shift();
  if (next === undefined) return;
  // A previous utterance the engine never finished would block this one: clear it first.
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(next.text);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? 'en-GB';
  u.rate = RATE;
  u.volume = Math.min(1, next.volume);
  // Keep a reference until it ends (Chrome drops unreferenced utterances' events).
  current = u;
  // Only this utterance may move the queue on, once (end and error can both fire, or neither).
  const done = () => {
    if (current === u) speakNext();
  };
  u.onend = done;
  u.onerror = done;
  watchdog = setTimeout(done, speechTimeoutMs(next.text, RATE));
  speechSynthesis.speak(u);
}

/** Drops queued calls with this tag that have not started (e.g. a countdown that stopped). */
export function dropQueued(tag: string): void {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i]!.tag === tag) queue.splice(i, 1);
}

/** Stops whatever is being said (e.g. when sounds are switched off). */
export function silence(): void {
  queue.length = 0;
  clearTimeout(watchdog);
  current = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
