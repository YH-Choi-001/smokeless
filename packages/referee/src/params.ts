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
  lackOfProgress: {
    /** The ball "progresses" when it moves this far from where it was (m). */
    ballMove: 0.03,
    /** The referee's count: usually 5 (R2018 §1.9) or 3 (2026 §2.7.2) seconds… */
    countS: { '2018': 5, '2026': 3 } as Record<RuleSet, number>,
    /** …started once the ball has been static this long. */
    noticeS: 2,
  },
  /** R2018 §1.10: ball outside the playing field for a count of five → "out of reach". */
  outOfReachS: 5,
  /** Pushing conditions must hold this long before the call (s). */
  pushingDebounceS: 0.3,
  /** Pushed out (waived): an opponent touched the robot within this window before it went out (s). */
  pushedOutWindowS: 0.5,
  /** How far a pushed-out robot is put back inside the boundary (m): "slightly" (2026 §2.8.4). */
  pushedOutNudge: 0.05,
  /**
   * One pushed-out waiver per robot within this time (s). Going straight back out after being put
   * back is the robot's own doing: out of bounds. (Without this, a scrum at the wall is waived
   * every few steps.)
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
