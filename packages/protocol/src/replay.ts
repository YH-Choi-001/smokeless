import { z } from 'zod';
import { SimConfigSchema } from './config';
import { MatchConfigSchema, type MatchPhase, type MatchState, type Team } from './match';
import { ROBOT_SLOTS } from './robot';
import {
  RobotField,
  SENSORS_OFFSET,
  SNAPSHOT_LENGTH,
  SnapshotIndex,
  robotOffset,
} from './snapshot';

/**
 * Replays: frames recorded from the snapshots the renderer receives, so a match can be watched
 * again, scrubbed and shared as a file.
 *
 * Frame layout: the snapshot's head (sim time, ball, robots: everything before the sensor block,
 * so `robotOffset()` and `SnapshotIndex` apply unchanged) followed by the match state. Sensor
 * debug data is not recorded. Tied to snapshot layout v3: bump the replay schemaVersion if the
 * snapshot head changes.
 */
export const REPLAY_POSE_FLOATS = SENSORS_OFFSET;

export const ReplayMatchField = {
  /** Index into REPLAY_PHASES (0 = no match). */
  phase: REPLAY_POSE_FLOATS,
  half: REPLAY_POSE_FLOATS + 1,
  clockS: REPLAY_POSE_FLOATS + 2,
  breakS: REPLAY_POSE_FLOATS + 3,
  home: REPLAY_POSE_FLOATS + 4,
  away: REPLAY_POSE_FLOATS + 5,
} as const;

export const REPLAY_STRIDE = REPLAY_POSE_FLOATS + 6;

export const REPLAY_PHASES: readonly (MatchPhase | null)[] = [
  null,
  'setup',
  'kickoff',
  'playing',
  'halftime',
  'finished',
];

/** The match as shown on the scoreboard at one replay frame. */
export interface ReplayMatchInfo {
  phase: MatchPhase;
  half: 1 | 2;
  clockS: number;
  breakS: number;
  score: Record<Team, number>;
}

export function replayMatchInfo(match: MatchState | null): ReplayMatchInfo | null {
  return match
    ? {
        phase: match.phase,
        half: match.half,
        clockS: match.clockS,
        breakS: match.breakS,
        score: match.score,
      }
    : null;
}

/**
 * Records frames into fixed-size chunks (no per-frame allocation), at most one per `minIntervalS`
 * of sim time, keeping roughly the last `maxFrames`. Sim time going backwards (a new world)
 * starts a new recording.
 */
export class ReplayRecorder {
  private chunks: Float32Array[] = [];
  private count = 0;
  private lastT = -Infinity;

  constructor(
    readonly maxFrames = 30 * 60 * 30,
    readonly minIntervalS = 1 / 30,
    readonly chunkFrames = 1800,
  ) {}

  get frameCount(): number {
    return this.count;
  }

  reset(): void {
    this.chunks = [];
    this.count = 0;
    this.lastT = -Infinity;
  }

  /** Records a snapshot if enough sim time has passed; returns whether it did. */
  record(snapshot: Float32Array, match: ReplayMatchInfo | null): boolean {
    const t = snapshot[SnapshotIndex.simTime]!;
    if (t < this.lastT - 1e-9) this.reset();
    else if (this.count > 0 && t - this.lastT < this.minIntervalS - 1e-6) return false;
    const inChunk = this.count % this.chunkFrames;
    if (inChunk === 0) this.chunks.push(new Float32Array(this.chunkFrames * REPLAY_STRIDE));
    const chunk = this.chunks[this.chunks.length - 1]!;
    const o = inChunk * REPLAY_STRIDE;
    chunk.set(snapshot.subarray(0, REPLAY_POSE_FLOATS), o);
    chunk[o + ReplayMatchField.phase] = match ? REPLAY_PHASES.indexOf(match.phase) : 0;
    chunk[o + ReplayMatchField.half] = match?.half ?? 1;
    chunk[o + ReplayMatchField.clockS] = match?.clockS ?? 0;
    chunk[o + ReplayMatchField.breakS] = match?.breakS ?? 0;
    chunk[o + ReplayMatchField.home] = match?.score.home ?? 0;
    chunk[o + ReplayMatchField.away] = match?.score.away ?? 0;
    this.count++;
    this.lastT = t;
    // Drop the oldest chunk once a whole chunk is beyond the limit.
    if (this.count - this.chunkFrames >= this.maxFrames) {
      this.chunks.shift();
      this.count -= this.chunkFrames;
    }
    return true;
  }

  /** A flat copy of the frames recorded at or after sim time `fromT`. */
  toArray(fromT = -Infinity): Float32Array {
    const all = new Float32Array(this.count * REPLAY_STRIDE);
    let k = 0;
    for (const chunk of this.chunks) {
      const n = Math.min(this.chunkFrames, this.count - k);
      all.set(chunk.subarray(0, n * REPLAY_STRIDE), k * REPLAY_STRIDE);
      k += n;
    }
    const first = Number.isFinite(fromT) ? frameIndexAt(all, fromT, true) : 0;
    return all.slice(first * REPLAY_STRIDE);
  }
}

export function replayFrameCount(frames: Float32Array): number {
  return Math.floor(frames.length / REPLAY_STRIDE);
}

export function replayTime(frames: Float32Array, index: number): number {
  return frames[index * REPLAY_STRIDE + SnapshotIndex.simTime]!;
}

/** Index of the last frame at or before `t` (or, with `atOrAfter`, the first at or after it). */
export function frameIndexAt(frames: Float32Array, t: number, atOrAfter = false): number {
  const n = replayFrameCount(frames);
  if (n === 0) return 0;
  let lo = 0;
  let hi = n - 1;
  if (atOrAfter) {
    if (replayTime(frames, hi) < t) return n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (replayTime(frames, mid) >= t) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  if (replayTime(frames, 0) > t) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (replayTime(frames, mid) <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/**
 * Writes the scene at sim time `t` into `out` (a snapshot-layout array, SNAPSHOT_LENGTH long),
 * interpolating between the two surrounding frames. The sensor block is zeroed. Returns the
 * index of the frame at or before `t`.
 */
export function sampleReplay(frames: Float32Array, t: number, out: Float32Array): number {
  const n = replayFrameCount(frames);
  out.fill(0, 0, SNAPSHOT_LENGTH);
  if (n === 0) return 0;
  const i = frameIndexAt(frames, t);
  const j = Math.min(i + 1, n - 1);
  const a = i * REPLAY_STRIDE;
  const b = j * REPLAY_STRIDE;
  const ta = frames[a]!;
  const tb = frames[b]!;
  const u = j > i && tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
  out.set(frames.subarray(a, a + REPLAY_POSE_FLOATS), 0);
  out[SnapshotIndex.simTime] = lerp(ta, tb, u);
  if (u === 0) return i;

  const p = SnapshotIndex.ballPos;
  for (let k = 0; k < 3; k++) {
    out[p + k] = lerp(frames[a + p + k]!, frames[b + p + k]!, u);
    out[SnapshotIndex.ballLinVel + k] = lerp(
      frames[a + SnapshotIndex.ballLinVel + k]!,
      frames[b + SnapshotIndex.ballLinVel + k]!,
      u,
    );
  }
  // Quaternion: normalised lerp along the shorter arc.
  const q = SnapshotIndex.ballQuat;
  let dot = 0;
  for (let k = 0; k < 4; k++) dot += frames[a + q + k]! * frames[b + q + k]!;
  const sign = dot < 0 ? -1 : 1;
  let norm = 0;
  for (let k = 0; k < 4; k++) {
    out[q + k] = lerp(frames[a + q + k]!, sign * frames[b + q + k]!, u);
    norm += out[q + k]! * out[q + k]!;
  }
  norm = Math.sqrt(norm) || 1;
  for (let k = 0; k < 4; k++) out[q + k] = out[q + k]! / norm;

  for (let slot = 0; slot < ROBOT_SLOTS; slot++) {
    const r = robotOffset(slot);
    // Robots appearing or leaving (deploy, penalty) are not interpolated.
    if (frames[a + r + RobotField.present] !== 1 || frames[b + r + RobotField.present] !== 1)
      continue;
    for (const f of [RobotField.x, RobotField.y, RobotField.z, RobotField.speed]) {
      out[r + f] = lerp(frames[a + r + f]!, frames[b + r + f]!, u);
    }
    const ya = frames[a + r + RobotField.yaw]!;
    const yb = frames[b + r + RobotField.yaw]!;
    const dy = Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya));
    out[r + RobotField.yaw] = ya + dy * u;
    for (const f of [RobotField.kicker, RobotField.dribbler]) {
      out[r + f] = lerp(frames[a + r + f]!, frames[b + r + f]!, u);
    }
  }
  return i;
}

/** The match state recorded with frame `index` (null: no match then). */
export function replayMatchAt(frames: Float32Array, index: number): ReplayMatchInfo | null {
  const o = index * REPLAY_STRIDE;
  const phase = REPLAY_PHASES[frames[o + ReplayMatchField.phase] ?? 0] ?? null;
  if (!phase) return null;
  return {
    phase,
    half: frames[o + ReplayMatchField.half] === 2 ? 2 : 1,
    clockS: frames[o + ReplayMatchField.clockS]!,
    breakS: frames[o + ReplayMatchField.breakS]!,
    score: { home: frames[o + ReplayMatchField.home]!, away: frames[o + ReplayMatchField.away]! },
  };
}

// ---- replay files -------------------------------------------------------------------------

/** A moment worth jumping to (a goal, a referee decision). */
export const ReplayMarkerSchema = z.object({
  t: z.number(),
  kind: z.string(),
  label: z.string(),
});
export type ReplayMarker = z.infer<typeof ReplayMarkerSchema>;

export const ReplayHeaderSchema = z.object({
  kind: z.literal('rcj-replay'),
  schemaVersion: z.literal(1),
  createdAt: z.string(),
  title: z.string(),
  simConfig: SimConfigSchema,
  /** Teams and timing, for robot colours and the scoreboard (null: development mode). */
  matchConfig: MatchConfigSchema.nullable(),
  stride: z.literal(REPLAY_STRIDE),
  frameCount: z.number().int().nonnegative(),
  markers: z.array(ReplayMarkerSchema),
});
export type ReplayHeader = z.infer<typeof ReplayHeaderSchema>;

/** A replay file: the header plus the frames as base64 little-endian float32. */
export const ReplayFileSchema = ReplayHeaderSchema.extend({ frames: z.string() });
export type ReplayFile = z.infer<typeof ReplayFileSchema>;

export function encodeReplayFile(header: ReplayHeader, frames: Float32Array): ReplayFile {
  const bytes = new Uint8Array(frames.length * 4);
  const view = new DataView(bytes.buffer);
  for (let k = 0; k < frames.length; k++) view.setFloat32(k * 4, frames[k]!, true);
  return { ...header, frameCount: replayFrameCount(frames), frames: toBase64(bytes) };
}

export function decodeReplayFile(json: unknown): { header: ReplayHeader; frames: Float32Array } {
  const file = ReplayFileSchema.parse(json);
  const bytes = fromBase64(file.frames);
  if (bytes.length !== file.frameCount * REPLAY_STRIDE * 4) {
    throw new Error(
      `Replay file is damaged: ${bytes.length} bytes for ${file.frameCount} frames of ${REPLAY_STRIDE} floats`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = new Float32Array(bytes.length / 4);
  for (let k = 0; k < frames.length; k++) frames[k] = view.getFloat32(k * 4, true);
  // Parsing with the header schema drops the encoded frames.
  return { header: ReplayHeaderSchema.parse(file), frames };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let line = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    line +=
      B64[(n >> 18) & 63]! +
      B64[(n >> 12) & 63]! +
      (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') +
      (i + 2 < bytes.length ? B64[n & 63]! : '=');
    if (line.length >= 4096) {
      parts.push(line);
      line = '';
    }
  }
  parts.push(line);
  return parts.join('');
}

function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  const lookup = new Uint8Array(128);
  for (let k = 0; k < B64.length; k++) lookup[B64.charCodeAt(k)] = k;
  const at = (i: number) => (i < clean.length ? lookup[clean.charCodeAt(i)]! : 0);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (at(i) << 18) | (at(i + 1) << 12) | (at(i + 2) << 6) | at(i + 3);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
