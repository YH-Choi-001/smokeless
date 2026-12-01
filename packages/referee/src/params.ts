import type { RuleSet } from '@rcj/protocol';

/**
 * Heuristics for the automatic referee's judgement calls. The rules leave these to the human
 * referee ("reasonable period", "substantially affects the game", "at the referee's discretion").
 * ASSUMPTION(A29): initial values; tune with real matches.
 */
export const REFEREE_PARAMS = {
  /** Gap below which two bodies count as touching (m). */
  contactMargin: 0.01,
  /** A neutral spot is occupied if a robot centre or the ball is within this distance (m). */
  spotClearance: 0.15,
  /**
   * Lack of progress = a stalemate (owner's definition, 2026-11-30; R2018 §1.9, 2026 §2.7.1):
   * - still: the ball does not move, whether or not a robot touches it (unreachable, or held
   *   without progress), or
   * - contested: two or more robots, or a robot and a wall, press on the ball from roughly
   *   opposite sides, so it barely moves (it may jiggle more than a still ball).
   */
  lackOfProgress: {
    /** Still: the ball is "still" while within this distance of where it was (m). */
    ballMove: 0.03,
    /** Contested: the ball "barely moves" while within this distance of where the contest began (m). */
    stalemateMove: 0.1,
    /** Contested: a robot and another robot or a wall touching the ball, ≥ 120° apart from it. */
    opposedCos: -0.5,
    /** Contested: losing contact this briefly in the scramble does not end the stalemate (s). */
    contactGraceS: 0.3,
    /** The referee's count: usually 5 (R2018 §1.9) or 3 (2026 §2.7.2) seconds… */
    countS: { '2018': 5, '2026': 3 } as Record<RuleSet, number>,
    /** …started once the stalemate has lasted this long. */
    noticeS: 2,
  },
  /** R2018 §1.10: ball behind a goal (owner, 2026-12-01) for a count of five → "out of reach". */
  outOfReachS: 5,
  /** Pushing conditions must hold this long before the call (s). */
  pushingDebounceS: 0.3,
  /**
   * Pushed out (waived): an opponent further inside the field touched the robot within this
   * window before it went out (s).
   */
  pushedOutWindowS: 0.5,
  /** How far a pushed-out robot is put back inside the boundary (m): "slightly" (2026 §2.8.4). */
  pushedOutNudge: 0.05,
  /**
   * A pushed-out robot is put back at the nearest spot this far clear of every other robot and the
   * ball (m), searched in rings of `pushedOutSearchStep` up to `pushedOutSearchRadius` around the
   * "slightly inside" point. Put back on top of its pusher, the physics shoved it straight back out.
   */
  pushedOutClearance: 0.03,
  pushedOutSearchStep: 0.02,
  pushedOutSearchRadius: 0.6,
  /**
   * After being put back, going out again within this time (s) without a fresh opponent contact
   * is the robot's own doing: out of bounds. Pushed out again by an opponent is waived again.
   */
  pushedOutCooldownS: 5,
  multipleDefense: {
    /** Conditions must hold this long (2018 "substantially affects the game"; 2026 immediate). */
    debounceS: { '2018': 1.0, '2026': 0.2 } as Record<RuleSet, number>,
    /** 2018: the ball must be within this distance of the penalty area to "affect the game" (m). */
    ballNear2018: 0.5,
    /** Repeated calls within this window count towards "damaged" (s). */
    repeatWindowS: { '2018': 20, '2026': 60 } as Record<RuleSet, number>,
    /** R2018 §1.12: moved out three times → damaged. 2026 §2.6.2 "repeatedly": same count. */
    damagedAfter: 3,
  },
  /** R2018 §3.5: entering the goal 3 times within 20 s → damaged. */
  goalEntry2018: { count: 3, windowS: 20 },
  /** A program that has ended, crashed or is unresponsive this long → damaged (s). */
  programDeadGraceS: 2,
} as const;
