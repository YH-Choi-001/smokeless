import { describe, expect, it } from 'vitest';
import { defaultSimConfig } from './config';
import { defaultMatchConfig } from './match';
import { MatchRecordSchema, WorkspaceSchema } from './records';
import {
  REPLAY_POSE_FLOATS,
  REPLAY_STRIDE,
  ReplayRecorder,
  decodeReplayFile,
  encodeReplayFile,
  replayFrameCount,
  replayMatchAt,
  sampleReplay,
  type ReplayHeader,
} from './replay';
import { ROBOT_SLOTS } from './robot';
import {
  ROBOT_STRIDE,
  RobotField,
  SENSORS_OFFSET,
  SNAPSHOT_LENGTH,
  SnapshotIndex,
  robotOffset,
} from './snapshot';

/** A snapshot at time t: ball moving along +X at 1 m/s, robot 1 turning, robot 2 absent. */
function snapshot(t: number): Float32Array {
  const s = new Float32Array(SNAPSHOT_LENGTH);
  s[SnapshotIndex.simTime] = t;
  s[SnapshotIndex.ballPos] = t;
  s[SnapshotIndex.ballQuat + 3] = 1;
  const r = robotOffset(0);
  s[r + RobotField.present] = 1;
  s[r + RobotField.x] = -t;
  s[r + RobotField.yaw] = Math.PI - 0.1 + t; // wraps past ±π
  s[SENSORS_OFFSET] = 123; // sensor data: not recorded
  return s;
}

const playing = {
  phase: 'playing' as const,
  half: 1 as const,
  clockS: 0,
  breakS: 0,
  score: { home: 1, away: 0 },
};

describe('replay recorder', () => {
  it('covers the snapshot head', () => {
    expect(REPLAY_POSE_FLOATS).toBe(SnapshotIndex.robots + ROBOT_SLOTS * ROBOT_STRIDE);
  });

  it('records at most one frame per interval and skips paused snapshots', () => {
    const rec = new ReplayRecorder(1000, 1 / 30);
    for (let k = 0; k <= 60; k++) rec.record(snapshot(k / 60), playing); // 60 Hz for 1 s
    expect(rec.frameCount).toBe(31);
    rec.record(snapshot(1), playing); // paused: same time again
    expect(rec.frameCount).toBe(31);
  });

  it('starts a new recording when sim time goes backwards', () => {
    const rec = new ReplayRecorder();
    rec.record(snapshot(5), null);
    rec.record(snapshot(6), null);
    rec.record(snapshot(0), null);
    expect(rec.frameCount).toBe(1);
  });

  it('keeps about the last maxFrames frames', () => {
    const rec = new ReplayRecorder(100, 0, 40);
    for (let k = 0; k < 1000; k++) rec.record(snapshot(k), null);
    expect(rec.frameCount).toBeGreaterThanOrEqual(100);
    expect(rec.frameCount).toBeLessThan(140);
    const frames = rec.toArray();
    expect(frames[(replayFrameCount(frames) - 1) * REPLAY_STRIDE]).toBe(999);
  });

  it('copies frames from a given time', () => {
    const rec = new ReplayRecorder(1000, 0);
    for (let k = 0; k < 10; k++) rec.record(snapshot(k), null);
    const frames = rec.toArray(4);
    expect(replayFrameCount(frames)).toBe(6);
    expect(frames[0]).toBe(4);
  });
});

describe('replay sampling', () => {
  const rec = new ReplayRecorder(1000, 0);
  for (let k = 0; k <= 10; k++) rec.record(snapshot(k * 0.1), k < 5 ? null : playing);
  const frames = rec.toArray();
  const out = new Float32Array(SNAPSHOT_LENGTH);

  it('interpolates the ball and robots between frames', () => {
    const i = sampleReplay(frames, 0.25, out);
    expect(i).toBe(2);
    expect(out[SnapshotIndex.simTime]).toBeCloseTo(0.25, 5);
    expect(out[SnapshotIndex.ballPos]).toBeCloseTo(0.25, 5);
    const r = robotOffset(0);
    expect(out[r + RobotField.present]).toBe(1);
    expect(out[r + RobotField.x]).toBeCloseTo(-0.25, 5);
    expect(out[robotOffset(1) + RobotField.present]).toBe(0);
    expect(out[SENSORS_OFFSET]).toBe(0);
  });

  it('turns robots the short way round across ±π', () => {
    sampleReplay(frames, 0.15, out);
    const yaw = out[robotOffset(0) + RobotField.yaw]!;
    // Between π − 0.1 + 0.1 = π and π + 0.1 (stored as float): close to π + 0.05 modulo 2π.
    expect(Math.cos(yaw)).toBeCloseTo(Math.cos(Math.PI + 0.05), 4);
  });

  it('clamps outside the recording and reports the match state', () => {
    expect(sampleReplay(frames, -1, out)).toBe(0);
    expect(sampleReplay(frames, 99, out)).toBe(10);
    expect(out[SnapshotIndex.ballPos]).toBeCloseTo(1, 5);
    expect(replayMatchAt(frames, 2)).toBeNull();
    expect(replayMatchAt(frames, 7)).toEqual(playing);
  });
});

describe('replay files', () => {
  it('round-trips the frames exactly and validates the header', () => {
    const rec = new ReplayRecorder(1000, 0);
    for (let k = 0; k < 7; k++) rec.record(snapshot(k * 0.37), playing);
    const frames = rec.toArray();
    const header: ReplayHeader = {
      kind: 'rcj-replay',
      schemaVersion: 1,
      createdAt: '2026-11-30T00:00:00Z',
      title: 'test',
      simConfig: defaultSimConfig(),
      matchConfig: defaultMatchConfig(),
      stride: REPLAY_STRIDE,
      frameCount: 0,
      markers: [{ t: 0.5, kind: 'goal', label: 'Goal home' }],
    };
    const file = JSON.parse(JSON.stringify(encodeReplayFile(header, frames))) as unknown;
    const back = decodeReplayFile(file);
    expect(back.frames).toEqual(frames);
    expect(back.header.frameCount).toBe(7);
    expect(back.header.markers).toEqual(header.markers);
    expect(() => decodeReplayFile({ ...(file as object), schemaVersion: 2 })).toThrow();
    expect(() => decodeReplayFile({ ...(file as object), frameCount: 8 })).toThrow(/damaged/);
  });
});

describe('record schemas', () => {
  it('accepts a workspace and rejects a malformed one', () => {
    const ws = {
      kind: 'rcj-workspace',
      schemaVersion: 1,
      exportedAt: '2026-11-30T00:00:00Z',
      mode: 'development',
      simConfig: defaultSimConfig(),
      matchConfig: defaultMatchConfig(),
      refereeMode: 'auto',
      deployed: [true, false, false, false],
      sketches: ['a', 'b', 'c', 'd'],
    };
    expect(WorkspaceSchema.parse(ws)).toEqual(ws);
    expect(WorkspaceSchema.safeParse({ ...ws, sketches: ['a'] }).success).toBe(false);
  });

  it('accepts a match record with a referee log', () => {
    const record = {
      schemaVersion: 1,
      finishedAt: '2026-11-30T00:00:00Z',
      simConfig: defaultSimConfig(),
      matchConfig: defaultMatchConfig(),
      refereeMode: 'auto',
      score: { home: 2, away: 1 },
      result: { home: 2, away: 1 },
      sketches: [{ slot: 0, team: 'home', sha256: null }],
      log: [{ t: 3, half: 1, clockS: 3, kind: 'goal', team: 'home', detail: 'Goal', auto: true }],
    };
    expect(MatchRecordSchema.parse(record)).toEqual(record);
    expect(
      MatchRecordSchema.safeParse({ ...record, log: [{ ...record.log[0], kind: 'foul' }] }).success,
    ).toBe(false);
  });
});
