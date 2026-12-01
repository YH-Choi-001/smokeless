import type { FieldSpec, Point2 } from '@rcj/field-specs';
import type {
  GoalColor,
  HumanCall,
  MatchEvent,
  MatchState,
  Penalty,
  PenaltyReason,
  RefereeCallKind,
  RefereeLogEntry,
  RefereeMode,
  RobotPose,
  RuleSet,
  Team,
} from '@rcj/protocol';
import {
  ROBOT_RADIUS,
  backInside,
  ballBehindGoal,
  diskBeyondLine,
  diskFullyInPenalty,
  diskInGoalMouth,
  diskPartlyInPenalty,
  diskTouchesWall,
  wallsTouchingDisc,
  goalSide,
  penaltyAreaSdf,
  pickSpot,
  type Occupant,
} from './geometry';
import { attackingGoal } from './match';
import { REFEREE_PARAMS as P } from './params';

/** A team robot as the referee sees it. */
export interface RefereeRobot {
  slot: number;
  team: Team;
  /** False while it is off the field (penalised). */
  onField: boolean;
  x: number;
  z: number;
  yaw: number;
  /** Its program has ended, crashed, is unresponsive, or is missing. */
  programDead: boolean;
}

/** What the referee observes in one simulation step. */
export interface RefereeView {
  /** Sim time (s). */
  t: number;
  spec: FieldSpec;
  ruleSet: RuleSet;
  penaltyDurationS: number;
  ball: { x: number; z: number; radius: number };
  robots: RefereeRobot[];
  /** Goal back walls the ball touched this step. */
  goalTouches: GoalColor[];
}

export type RefereeCommand =
  | { kind: 'removeRobot'; slot: number }
  | { kind: 'placeRobot'; slot: number; pose: RobotPose }
  | { kind: 'placeBall'; x: number; z: number };

export interface RefereeState {
  mode: RefereeMode;
  penalties: Penalty[];
  log: RefereeLogEntry[];
  lastOpponentContact: Record<number, number>;
  /** Time of each robot's last pushed-out waiver. */
  lastPushedOut: Record<number, number>;
  /** R2018 §1.7: each team's goalie, if any. */
  goalie: Record<Team, number | null>;
  /** R2018 §1.7: whether each robot was completely inside its own penalty area last step. */
  fullyInOwnArea: Record<number, boolean>;
  inGoal: Record<number, boolean>;
  goalEntries: Record<number, number[]>;
  multiDefenseSince: number | null;
  multiDefenseHistory: Record<number, number[]>;
  pushingSince: number | null;
  /** Still-ball stalemate: where the ball last moved to, and when. */
  ballAnchor: { x: number; z: number; t: number };
  /** Contested stalemate: where it began, since when, and when opposed contact was last seen. */
  stalemate: { x: number; z: number; since: number; lastSeen: number } | null;
  lastLopSpot: Point2 | null;
  /**
   * Sim time when lack of progress will be called if nothing changes (null: no stalemate). The
   * referee's count runs over the last `countS` seconds before it (sound cues count down).
   */
  lackOfProgressDueAt: number | null;
  /** 2018: when the ball came to be behind a goal (out of reach), or null. */
  ballBehindGoalSince: number | null;
  deadSince: Record<number, number>;
}

export interface RefereeOutput {
  state: RefereeState;
  matchEvents: MatchEvent[];
  commands: RefereeCommand[];
}

const MAX_LOG = 200;

export function initialRefereeState(mode: RefereeMode, t = 0): RefereeState {
  return {
    mode,
    penalties: [],
    log: [],
    lastOpponentContact: {},
    lastPushedOut: {},
    goalie: { home: null, away: null },
    fullyInOwnArea: {},
    inGoal: {},
    goalEntries: {},
    multiDefenseSince: null,
    multiDefenseHistory: {},
    pushingSince: null,
    ballAnchor: { x: 0, z: 0, t },
    stalemate: null,
    lastLopSpot: null,
    lackOfProgressDueAt: null,
    ballBehindGoalSince: null,
    deadSince: {},
  };
}

/** Collects decisions for one step. */
class Ctx {
  readonly matchEvents: MatchEvent[] = [];
  readonly commands: RefereeCommand[] = [];
  constructor(
    readonly state: RefereeState,
    readonly view: RefereeView,
    readonly match: MatchState,
    readonly auto: boolean,
  ) {}

  log(kind: RefereeCallKind, detail: string, extra: Partial<RefereeLogEntry> = {}): void {
    const entry: RefereeLogEntry = {
      t: this.view.t,
      half: this.match.half,
      clockS: this.match.clockS,
      kind,
      detail,
      auto: this.auto,
      ...extra,
    };
    this.state.log = [...this.state.log, entry].slice(-MAX_LOG);
  }

  output(): RefereeOutput {
    return { state: this.state, matchEvents: this.matchEvents, commands: this.commands };
  }
}

const is2018 = (v: RefereeView) => v.ruleSet === '2018';
const rule = (v: RefereeView, s2018: string, s2026: string) =>
  is2018(v) ? `R2018 ${s2018}` : `2026 ${s2026}`;

function cloneState(s: RefereeState): RefereeState {
  return {
    ...s,
    penalties: [...s.penalties],
    lastOpponentContact: { ...s.lastOpponentContact },
    lastPushedOut: { ...s.lastPushedOut },
    goalie: { ...s.goalie },
    fullyInOwnArea: { ...s.fullyInOwnArea },
    inGoal: { ...s.inGoal },
    goalEntries: { ...s.goalEntries },
    multiDefenseHistory: { ...s.multiDefenseHistory },
    deadSince: { ...s.deadSince },
    stalemate: s.stalemate && { ...s.stalemate },
  };
}

function ownGoalSide(view: RefereeView, match: MatchState, team: Team): 1 | -1 {
  return goalSide(view.spec, attackingGoal(match, team)) === 1 ? -1 : 1;
}

function onField(view: RefereeView): RefereeRobot[] {
  return view.robots.filter((r) => r.onField);
}

function occupants(view: RefereeView, exceptSlot?: number, includeBall = true): Occupant[] {
  const out: Occupant[] = onField(view).filter((r) => r.slot !== exceptSlot);
  if (includeBall) out.push(view.ball);
  return out;
}

const touching = (a: { x: number; z: number }, b: { x: number; z: number }, reach: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) <= reach + P.contactMargin;
const touchesBall = (r: RefereeRobot, v: RefereeView) =>
  touching(r, v.ball, ROBOT_RADIUS + v.ball.radius);
const robotsTouch = (a: RefereeRobot, b: RefereeRobot) => touching(a, b, 2 * ROBOT_RADIUS);
/** Two robots in contact, directly or through the ball between them (owner, 2026-11-30). */
const inContact = (a: RefereeRobot, b: RefereeRobot, v: RefereeView) =>
  robotsTouch(a, b) || (touchesBall(a, v) && touchesBall(b, v));
const distToBall = (r: { x: number; z: number }, v: RefereeView) =>
  Math.hypot(r.x - v.ball.x, r.z - v.ball.z);

/** Facing vector → sim yaw (yaw 0 faces +X; facing = (cos yaw, −sin yaw)). */
const yawFacing = (dx: number, dz: number) => Math.atan2(-dz, dx);

// ---- executor (shared by the automatic and the human referee) ----------------------------

function penalise(c: Ctx, robot: RefereeRobot, reason: PenaltyReason, detail: string): void {
  const { view, state } = c;
  state.penalties = [
    ...state.penalties.filter((p) => p.slot !== robot.slot),
    {
      slot: robot.slot,
      reason,
      since: view.t,
      until: view.t + view.penaltyDurationS,
      removedAt: { x: robot.x, z: robot.z },
    },
  ];
  if (state.goalie[robot.team] === robot.slot) state.goalie[robot.team] = null;
  c.commands.push({ kind: 'removeRobot', slot: robot.slot });
  c.log(reason === 'outOfBounds' ? 'outOfBounds' : 'damaged', detail, {
    slot: robot.slot,
    team: robot.team,
  });
}

/** Return placement: 2018 nearest free spot to where it was removed, not aiming at the ball;
 *  2026 the free spot furthest from the ball, facing its own goal. */
function returnPose(c: Ctx, slot: number, team: Team, removedAt: Point2): RobotPose {
  const { view } = c;
  const occ = occupants(view, slot);
  if (is2018(view)) {
    const s = pickSpot(view.spec, occ, P.spotClearance, removedAt, 'nearest');
    return { x: s.x, z: s.z, yaw: yawFacing(s.x - view.ball.x, s.z - view.ball.z) };
  }
  const s = pickSpot(view.spec, occ, P.spotClearance, view.ball, 'furthest');
  return { x: s.x, z: s.z, yaw: ownGoalSide(view, c.match, team) > 0 ? 0 : Math.PI };
}

function returnRobot(c: Ctx, penalty: Penalty, why: string): void {
  const robot = c.view.robots.find((r) => r.slot === penalty.slot);
  if (!robot) return;
  c.state.penalties = c.state.penalties.filter((p) => p.slot !== penalty.slot);
  const pose = returnPose(c, robot.slot, robot.team, penalty.removedAt);
  c.commands.push({ kind: 'placeRobot', slot: robot.slot, pose });
  c.log('returned', `${why}; placed on a neutral spot (${rule(c.view, '§1.10', '§2.8.3')})`, {
    slot: robot.slot,
    team: robot.team,
  });
}

function moveBallToSpot(
  c: Ctx,
  which: 'nearest' | 'furthest',
  kind: RefereeCallKind,
  detail: string,
  exclude?: Point2,
): Point2 {
  const { view } = c;
  const spot = pickSpot(
    view.spec,
    occupants(view, undefined, false),
    P.spotClearance,
    view.ball,
    which,
    exclude,
  );
  c.commands.push({ kind: 'placeBall', x: spot.x, z: spot.z });
  c.state.ballAnchor = { x: spot.x, z: spot.z, t: view.t };
  c.state.stalemate = null;
  c.state.lackOfProgressDueAt = null;
  c.log(kind, detail);
  return spot;
}

function callPushing(c: Ctx): void {
  c.state.pushingSince = null;
  if (is2018(c.view)) {
    moveBallToSpot(
      c,
      'nearest',
      'pushing',
      'Pushing the goalie: ball to the nearest free neutral spot (R2018 §1.8)',
    );
  } else {
    moveBallToSpot(
      c,
      'furthest',
      'pushing',
      'Pushing: ball to the furthest free neutral spot (2026 §2.6.3)',
    );
  }
}

function callLackOfProgress(c: Ctx): void {
  const { state } = c;
  const repeated = state.lastLopSpot !== null;
  const spot = moveBallToSpot(
    c,
    'nearest',
    'lackOfProgress',
    `Lack of progress: ball to the nearest free neutral spot${repeated ? ' (a different one)' : ''} (${rule(c.view, '§1.9', '§2.7.2')})`,
    state.lastLopSpot ?? undefined,
  );
  state.lastLopSpot = spot;
}

function callMultipleDefense(c: Ctx, robot: RefereeRobot): void {
  const { view, state } = c;
  const window = P.multipleDefense.repeatWindowS[view.ruleSet];
  const history = (state.multiDefenseHistory[robot.slot] ?? []).filter((t) => view.t - t <= window);
  history.push(view.t);
  state.multiDefenseHistory[robot.slot] = history;
  state.multiDefenseSince = null;
  if (history.length >= P.multipleDefense.damagedAfter) {
    state.multiDefenseHistory[robot.slot] = [];
    penalise(
      c,
      robot,
      'damaged',
      `Multiple defence ${history.length} times: deemed damaged (${rule(view, '§1.12', '§2.6.2')})`,
    );
    return;
  }
  const occ = occupants(view, robot.slot);
  let pose: RobotPose;
  if (is2018(view)) {
    if (history.length === 1) {
      const s = pickSpot(view.spec, occ, P.spotClearance, robot, 'nearest');
      pose = { x: s.x, z: s.z, yaw: yawFacing(s.x - view.ball.x, s.z - view.ball.z) };
    } else {
      // Repeated: a free spot on the other side of the field, facing the nearest wall.
      const own = ownGoalSide(view, c.match, robot.team);
      const far = { x: -own * view.spec.playLength, z: robot.z };
      const s = pickSpot(view.spec, occ, P.spotClearance, far, 'nearest');
      const hx = view.spec.playLength / 2 - Math.abs(s.x);
      const hz = view.spec.playWidth / 2 - Math.abs(s.z);
      pose = {
        x: s.x,
        z: s.z,
        yaw: hx < hz ? yawFacing(Math.sign(s.x) || 1, 0) : yawFacing(0, Math.sign(s.z) || 1),
      };
    }
  } else {
    const s = pickSpot(view.spec, occ, P.spotClearance, view.ball, 'furthest');
    pose = { x: s.x, z: s.z, yaw: ownGoalSide(view, c.match, robot.team) > 0 ? 0 : Math.PI };
  }
  c.commands.push({ kind: 'placeRobot', slot: robot.slot, pose });
  c.log(
    'multipleDefense',
    `Multiple defence: robot further from the ball moved to a neutral spot (${rule(view, '§1.12', '§2.6.2')})`,
    { slot: robot.slot, team: robot.team },
  );
}

// ---- automatic referee ------------------------------------------------------------------

/** One step of the automatic referee (call while the match is being played). */
export function stepReferee(
  view: RefereeView,
  prev: RefereeState,
  match: MatchState,
): RefereeOutput {
  const c = new Ctx(cloneState(prev), view, match, true);
  const { state } = c;
  if (match.phase !== 'playing' || state.mode !== 'auto') {
    state.lackOfProgressDueAt = null;
    return c.output();
  }

  // 1. Goals end play immediately (R2018 §1.6, 2026 §2.4.1).
  for (const goal of view.goalTouches) {
    const team: Team = attackingGoal(match, 'home') === goal ? 'home' : 'away';
    c.matchEvents.push({ type: 'goal', team });
    c.log(
      'goal',
      `Goal: the ball touched the back wall of the ${goal} goal (${rule(view, '§1.6', '§2.4.1')})`,
      {
        team,
        goal,
      },
    );
    return c.output();
  }

  // 2. Penalties served: robots come back (the minute runs without time stoppage).
  for (const p of state.penalties) {
    if (view.t >= p.until)
      returnRobot(c, p, `Penalty served (${Math.round(view.penaltyDurationS)} s)`);
  }

  const robots = onField(view).filter((r) => !state.penalties.some((p) => p.slot === r.slot));

  // Opponent contacts that push a robot outwards (for the pushed-out waiver): the opponent is
  // further inside the field. In a scrum that drives over the line together, only the robots
  // pushed from the inside are waived, not the ones doing the pushing.
  const inset = (r: RefereeRobot) =>
    Math.min(view.spec.playLength / 2 - Math.abs(r.x), view.spec.playWidth / 2 - Math.abs(r.z));
  for (const a of robots) {
    for (const b of robots) {
      // A robot the referee has just put back into the pile is not pushing anyone.
      const justPlaced = view.t - (state.lastPushedOut[b.slot] ?? -Infinity) <= P.pushedOutWindowS;
      if (
        a.team !== b.team &&
        !justPlaced &&
        robotsTouch(a, b) &&
        inset(b) > inset(a) + P.contactMargin
      )
        state.lastOpponentContact[a.slot] = view.t;
    }
  }

  /** Poses of robots put back during this step (so two are not put on the same spot). */
  const placed: Occupant[] = [];
  for (const r of robots) {
    // 3. Damaged: the robot no longer responds (program ended, crashed or unresponsive).
    if (r.programDead) {
      state.deadSince[r.slot] ??= view.t;
      if (view.t - state.deadSince[r.slot]! >= P.programDeadGraceS) {
        delete state.deadSince[r.slot];
        penalise(
          c,
          r,
          'damaged',
          `Damaged: the robot does not respond (${rule(view, '§1.11', '§2.9.2')})`,
        );
        continue;
      }
    } else delete state.deadSince[r.slot];

    // 4. Out of bounds.
    const out = is2018(view)
      ? diskBeyondLine(view.spec, r.x, r.z)
      : diskTouchesWall(view.spec, r.x, r.z, P.contactMargin) ||
        diskFullyInPenalty(view.spec, 1, r.x, r.z) ||
        diskFullyInPenalty(view.spec, -1, r.x, r.z);
    if (out) {
      // Pushed out: an opponent touched it shortly before, and (if it was put back recently)
      // touched it again since then. Drifting back out on its own after being put back clear of
      // everyone is the robot's own doing.
      const contact = state.lastOpponentContact[r.slot] ?? -Infinity;
      const putBack = state.lastPushedOut[r.slot] ?? -Infinity;
      const pushed = view.t - contact <= P.pushedOutWindowS && contact > putBack;
      const recentlyWaived = view.t - putBack < P.pushedOutCooldownS;
      if (pushed) {
        state.lastPushedOut[r.slot] = view.t;
        const pose = pushedOutPose(view, r, placed);
        placed.push(pose);
        c.commands.push({ kind: 'placeRobot', slot: r.slot, pose });
        c.log(
          'pushedOut',
          `Pushed out by an opponent: no penalty, put back on the field (${rule(view, '§1.10', '§2.8.4')})`,
          {
            slot: r.slot,
            team: r.team,
          },
        );
      } else {
        const why = recentlyWaived
          ? `went out again on its own within ${P.pushedOutCooldownS} s of being put back`
          : is2018(view)
            ? 'whole robot beyond the white line (R2018 §1.10)'
            : diskTouchesWall(view.spec, r.x, r.z, P.contactMargin)
              ? 'touched a wall (2026 §2.8.1)'
              : 'completely inside a penalty area (2026 §2.6.1)';
        penalise(
          c,
          r,
          'outOfBounds',
          `Out of bounds: ${why}; off for ${Math.round(view.penaltyDurationS)} s`,
        );
      }
      continue;
    }

    // 5. R2018 §3.5: entering the goal three times within 20 s → damaged.
    if (is2018(view)) {
      const inside = diskInGoalMouth(view.spec, r.x, r.z);
      if (inside && !state.inGoal[r.slot]) {
        const entries = [...(state.goalEntries[r.slot] ?? []), view.t].filter(
          (t) => view.t - t <= P.goalEntry2018.windowS,
        );
        state.goalEntries[r.slot] = entries;
        c.log(
          'goalEntry',
          `Entered the goal (${entries.length}/${P.goalEntry2018.count} in ${P.goalEntry2018.windowS} s) (R2018 §3.5)`,
          {
            slot: r.slot,
            team: r.team,
          },
        );
        if (entries.length >= P.goalEntry2018.count) {
          state.goalEntries[r.slot] = [];
          penalise(c, r, 'damaged', 'Damaged: entered the goal 3 times within 20 s (R2018 §3.5)');
        }
      }
      state.inGoal[r.slot] = inside;
    }
  }

  const playing = onField(view).filter((r) => !state.penalties.some((p) => p.slot === r.slot));
  updateGoalies(view, match, state, playing);

  // 6. R2018 §1.11: if all robots are out of bounds, penalties are dropped: neutral kick-off.
  if (
    is2018(view) &&
    view.robots.length > 0 &&
    playing.length === 0 &&
    state.penalties.every((p) => p.reason === 'outOfBounds')
  ) {
    c.matchEvents.push({ type: 'neutralKickoff' });
    c.log(
      'neutralKickoff',
      'All robots out of bounds: penalties discarded, neutral kick-off (R2018 §1.11)',
    );
    return c.output();
  }

  // 7. Pushing (resolved before multiple defence, 2026 §2.6.5).
  if (pushingCondition(view, match, state, playing)) {
    state.pushingSince ??= view.t;
    if (view.t - state.pushingSince >= P.pushingDebounceS) {
      callPushing(c);
      return c.output();
    }
  } else state.pushingSince = null;

  // 8. Multiple defence.
  const offender = multipleDefenseOffender(view, match, playing);
  if (offender) {
    state.multiDefenseSince ??= view.t;
    if (view.t - state.multiDefenseSince >= P.multipleDefense.debounceS[view.ruleSet]) {
      callMultipleDefense(c, offender);
      return c.output();
    }
  } else state.multiDefenseSince = null;

  // 9. Lack of progress: a stalemate for the notice time plus the referee's count.
  if (lackOfProgress(view, state, playing)) {
    callLackOfProgress(c);
    return c.output();
  }

  // 10. R2018 §1.10: ball out of reach for a count of five → nearest free neutral spot. Only
  // behind a goal (owner, 2026-12-01): elsewhere in the outer area a robot can reach it with up
  // to 3/4 of its body over the line, so a ball stuck there is lack of progress (step 9).
  if (is2018(view)) {
    if (ballBehindGoal(view.spec, view.ball.x, view.ball.z)) {
      state.ballBehindGoalSince ??= view.t;
      if (view.t - state.ballBehindGoalSince >= P.outOfReachS) {
        state.ballBehindGoalSince = null;
        moveBallToSpot(
          c,
          'nearest',
          'outOfReach',
          'Ball out of reach behind the goal: to the nearest free neutral spot (R2018 §1.10)',
        );
      }
    } else state.ballBehindGoalSince = null;
  }

  return c.output();
}

/**
 * Updates the stalemate trackers and says whether lack of progress is due: the ball still
 * (touched or not) or contested (pressed from opposite sides, barely moving) for the notice
 * time plus the count (R2018 §1.9, 2026 §2.7; A29).
 */
function lackOfProgress(view: RefereeView, state: RefereeState, robots: RefereeRobot[]): boolean {
  const L = P.lackOfProgress;
  const due = L.noticeS + L.countS[view.ruleSet];
  const { ball } = view;
  const moved = (p: Point2) => Math.hypot(ball.x - p.x, ball.z - p.z);

  // A different spot is only needed while the ball stays around the last one.
  if (state.lastLopSpot && moved(state.lastLopSpot) > L.stalemateMove) state.lastLopSpot = null;

  // Still: the ball does not move, whether or not a robot touches it (unreachable, or a robot
  // holding it without progress).
  if (moved(state.ballAnchor) > L.ballMove) state.ballAnchor = { x: ball.x, z: ball.z, t: view.t };
  // (With no robot in play, e.g. all serving penalties, there is nothing to make progress.)
  const stillDue = robots.length > 0 ? state.ballAnchor.t + due : null;

  const touching = robots.filter((r) => touchesBall(r, view));

  // Contested: a robot pressing on the ball against another robot or a wall (owner, 2026-11-30)
  // from roughly the opposite side. Directions are from the ball; walls come after the robots.
  const pressers: Point2[] = touching.map((r) => ({ x: r.x - ball.x, z: r.z - ball.z }));
  const robotCount = pressers.length;
  if (robotCount > 0)
    pressers.push(...wallsTouchingDisc(view.spec, ball.x, ball.z, ball.radius, P.contactMargin));
  let opposed = false;
  for (let i = 0; i < robotCount && !opposed; i++) {
    for (let j = i + 1; j < pressers.length && !opposed; j++) {
      const a = pressers[i]!;
      const b = pressers[j]!;
      const cos = (a.x * b.x + a.z * b.z) / (Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z) || 1);
      opposed = cos <= L.opposedCos;
    }
  }
  const st = state.stalemate;
  if (st && moved(st) > L.stalemateMove) state.stalemate = null;
  else if (st && !opposed && view.t - st.lastSeen > L.contactGraceS) state.stalemate = null;
  if (opposed) {
    if (state.stalemate) state.stalemate.lastSeen = view.t;
    else state.stalemate = { x: ball.x, z: ball.z, since: view.t, lastSeen: view.t };
  }
  const contestedDue = state.stalemate ? state.stalemate.since + due : null;

  const dueAt =
    stillDue === null
      ? contestedDue
      : contestedDue === null
        ? stillDue
        : Math.min(stillDue, contestedDue);
  state.lackOfProgressDueAt = dueAt;
  return dueAt !== null && view.t >= dueAt - 1e-9;
}

function pushingCondition(
  view: RefereeView,
  match: MatchState,
  state: RefereeState,
  robots: RefereeRobot[],
): boolean {
  for (const a of robots) {
    for (const d of robots) {
      // Touching includes pushing through the ball (owner, 2026-11-30): the rule stops teams from
      // winning by out-pushing opponents with stronger motors.
      if (a.team === d.team || !inContact(a, d, view)) continue;
      if (!touchesBall(a, view) && !touchesBall(d, view)) continue;
      // d defends the penalty area of its own goal; a attacks it.
      const side = ownGoalSide(view, match, d.team);
      if (is2018(view)) {
        if (state.goalie[d.team] === d.slot) return true;
      } else if (
        diskPartlyInPenalty(view.spec, side, a.x, a.z) ||
        diskPartlyInPenalty(view.spec, side, d.x, d.z)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Where a pushed-out robot is put back (no penalty): "slightly" inside the field (2026 §2.8.4) and,
 * if it was pushed completely into a penalty area (2026), half out of it again. Then the nearest
 * spot to that clear of every other robot and the ball, so the physics does not shove it straight
 * back out (it is usually wedged against the opponent that pushed it).
 */
function pushedOutPose(view: RefereeView, r: RefereeRobot, placed: Occupant[] = []): RobotPose {
  const back = backInside(view.spec, r.x, r.z, P.pushedOutNudge);
  if (!is2018(view)) {
    for (const side of [1, -1] as const) {
      if (diskFullyInPenalty(view.spec, side, back.x, back.z)) {
        back.x = side * (view.spec.playLength / 2 - view.spec.penaltyArea.depth);
      }
    }
  }
  const others = [...onField(view).filter((o) => o.slot !== r.slot), ...placed];
  const gap = 2 * ROBOT_RADIUS + P.pushedOutClearance;
  const ballGap = ROBOT_RADIUS + view.ball.radius + P.pushedOutClearance;
  const allowed = (x: number, z: number) =>
    others.every((o) => Math.hypot(o.x - x, o.z - z) >= gap) &&
    Math.hypot(view.ball.x - x, view.ball.z - z) >= ballGap &&
    (is2018(view) ||
      (!diskFullyInPenalty(view.spec, 1, x, z) && !diskFullyInPenalty(view.spec, -1, x, z)));
  // Rings of candidates around `back`, nearest first; each clamped inside the field.
  const step = P.pushedOutSearchStep;
  for (let ring = 0; ring * step <= P.pushedOutSearchRadius; ring++) {
    const n = ring === 0 ? 1 : Math.ceil(2 * Math.PI * ring); // about one per step of arc
    let best: Point2 | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      const p = backInside(
        view.spec,
        back.x + ring * step * Math.cos(a),
        back.z + ring * step * Math.sin(a),
        P.pushedOutNudge,
      );
      const d = Math.hypot(p.x - back.x, p.z - back.z);
      if (d < bestD && allowed(p.x, p.z)) {
        best = p;
        bestD = d;
      }
    }
    if (best) return { ...best, yaw: r.yaw };
  }
  return { ...back, yaw: r.yaw };
}

/**
 * R2018 §1.7: "The robot moving first into the penalty area on a team's defending side completely
 * (with every part of it) is designated as goalie until a part of it leaves the penalty area."
 * - The goalie loses the status as soon as any part of it leaves (literal reading, owner
 *   2026-11-30): it must stay completely inside.
 * - Only a robot that moves completely in while its team has no goalie becomes goalie. A teammate
 *   already completely inside must leave and re-enter (owner, 2026-11-30). Ties: lowest slot.
 */
function updateGoalies(
  view: RefereeView,
  match: MatchState,
  state: RefereeState,
  robots: RefereeRobot[],
): void {
  if (!is2018(view)) return;
  for (const team of ['home', 'away'] as Team[]) {
    const side = ownGoalSide(view, match, team);
    const current = robots.find((r) => r.slot === state.goalie[team]);
    let goalie =
      current && diskFullyInPenalty(view.spec, side, current.x, current.z) ? current.slot : null;
    for (const r of robots) {
      if (r.team !== team) continue;
      const fully = diskFullyInPenalty(view.spec, side, r.x, r.z);
      if (goalie === null && fully && !state.fullyInOwnArea[r.slot]) goalie = r.slot;
      state.fullyInOwnArea[r.slot] = fully;
    }
    state.goalie[team] = goalie;
  }
  // Robots off the field (penalties) start afresh when they come back.
  for (const slot of Object.keys(state.fullyInOwnArea).map(Number)) {
    if (!robots.some((r) => r.slot === slot)) delete state.fullyInOwnArea[slot];
  }
}

function multipleDefenseOffender(
  view: RefereeView,
  match: MatchState,
  robots: RefereeRobot[],
): RefereeRobot | null {
  for (const team of ['home', 'away'] as Team[]) {
    const mates = robots.filter((r) => r.team === team);
    if (mates.length < 2) continue;
    // Only the defending team's own penalty area counts: attackers in the opponent's area are
    // never multiple defence (R2018 §1.12 "its own penalty area"; 2026 §2.6.2 per the owner,
    // 2026-11-30).
    const side = ownGoalSide(view, match, team);
    const inArea = mates.filter((r) => diskPartlyInPenalty(view.spec, side, r.x, r.z));
    if (inArea.length < 2) continue;
    // 2018: only when it "substantially affects the game": the ball is near the area.
    if (
      is2018(view) &&
      penaltyAreaSdf(view.spec, side, view.ball.x, view.ball.z) > P.multipleDefense.ballNear2018
    )
      continue;
    return inArea.reduce((far, r) => (distToBall(r, view) > distToBall(far, view) ? r : far));
  }
  return null;
}

// ---- human referee ------------------------------------------------------------------------

/** A call by the human referee (human mode). Executed exactly like the automatic referee's. */
export function applyHumanCall(
  view: RefereeView,
  prev: RefereeState,
  match: MatchState,
  call: HumanCall,
): RefereeOutput {
  const c = new Ctx(cloneState(prev), view, match, false);
  const { state } = c;
  const robot = 'slot' in call ? view.robots.find((r) => r.slot === call.slot) : undefined;
  switch (call.kind) {
    case 'outOfBounds':
      if (robot?.onField)
        penalise(
          c,
          robot,
          'outOfBounds',
          `Out of bounds (referee); off for ${Math.round(view.penaltyDurationS)} s`,
        );
      break;
    case 'damaged':
      if (robot?.onField) penalise(c, robot, 'damaged', 'Damaged (referee)');
      break;
    case 'pushedOut':
      if (robot?.onField) {
        state.lastPushedOut[robot.slot] = view.t;
        c.commands.push({ kind: 'placeRobot', slot: robot.slot, pose: pushedOutPose(view, robot) });
        c.log('pushedOut', `Pushed out (referee): no penalty (${rule(view, '§1.10', '§2.8.4')})`, {
          slot: robot.slot,
          team: robot.team,
        });
      }
      break;
    case 'returnRobot': {
      const p = state.penalties.find((x) => x.slot === call.slot);
      if (p) returnRobot(c, p, 'Returned by the referee');
      break;
    }
    case 'multipleDefense':
      if (robot?.onField) callMultipleDefense(c, robot);
      break;
    case 'pushing':
      callPushing(c);
      break;
    case 'lackOfProgress':
      callLackOfProgress(c);
      break;
    case 'neutralKickoff':
      c.matchEvents.push({ type: 'neutralKickoff' });
      c.log('neutralKickoff', 'Neutral kick-off (referee)');
      break;
    case 'placeBall':
      c.commands.push({ kind: 'placeBall', x: call.x, z: call.z });
      c.log('ballPlaced', 'Ball placed by the referee');
      break;
    case 'placeRobot':
      if (robot?.onField) {
        c.commands.push({ kind: 'placeRobot', slot: call.slot, pose: call.pose });
        c.log('robotPlaced', 'Robot placed by the referee', { slot: call.slot, team: robot.team });
      }
      break;
  }
  return c.output();
}

/**
 * At every kick-off all penalised robots may return (R2018 §1.3, 2026 §2.3.6); the kick-off
 * placement puts them back on the field.
 */
/**
 * A goal called by the human referee (the panel's goal button, a MatchEvent): logged like the
 * automatic referee's, so it reaches the match record and the replay markers. Ignored unless the
 * ball is in play.
 */
export function refereeOnHumanGoal(
  prev: RefereeState,
  t: number,
  match: MatchState,
  team: Team,
  ruleSet: RuleSet,
): RefereeState {
  if (match.phase !== 'playing') return prev;
  const goal = attackingGoal(match, team);
  const entry: RefereeLogEntry = {
    t,
    half: match.half,
    clockS: match.clockS,
    kind: 'goal',
    team,
    goal,
    detail: `Goal for ${team} in the ${goal} goal, called by the referee (${ruleSet === '2018' ? 'R2018 §1.6' : '2026 §2.4.1'})`,
    auto: false,
  };
  return { ...prev, log: [...prev.log, entry].slice(-MAX_LOG) };
}

export function refereeOnKickoff(
  prev: RefereeState,
  t: number,
  match: MatchState,
  ruleSet: RuleSet,
): RefereeState {
  const state = cloneState(prev);
  if (state.penalties.length > 0) {
    state.log = [
      ...state.log,
      {
        t,
        half: match.half,
        clockS: match.clockS,
        kind: 'penaltiesCleared' as const,
        detail: `Kick-off: penalised robots return (${ruleSet === '2018' ? 'R2018 §1.3' : '2026 §2.3.6'})`,
        auto: true,
      },
    ].slice(-MAX_LOG);
  }
  return {
    ...initialRefereeState(state.mode, t),
    log: state.log,
    multiDefenseHistory: state.multiDefenseHistory,
    goalEntries: state.goalEntries,
  };
}
