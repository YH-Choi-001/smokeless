import {
  otherGoal,
  otherTeam,
  type MatchCommand,
  type MatchConfig,
  type MatchEvent,
  type MatchState,
  type RuleSet,
  type Team,
} from '@rcj/protocol';

export interface MatchStep {
  state: MatchState;
  commands: MatchCommand[];
}

export function initialMatchState(config: MatchConfig): MatchState {
  return {
    phase: 'setup',
    half: 1,
    clockS: 0,
    breakS: 0,
    score: { home: 0, away: 0 },
    kickoffTeam: config.kickoffFirst,
    homeAttacks: config.homeAttacksFirst,
    config,
  };
}

/**
 * Match flow as a pure reducer (CLAUDE.md §2, principle 6): halves, clock, score, kick-offs and
 * side swaps. Rule detectors (phase 6) and the human referee drive it with the same events.
 *
 * setup → kickoff → playing ⇄ kickoff (after a goal) → halftime → kickoff (2nd half) → … → finished
 */
export function reduceMatch(state: MatchState, event: MatchEvent, ruleSet: RuleSet): MatchStep {
  const none: MatchCommand[] = [];
  switch (event.type) {
    case 'configure':
      if (state.phase !== 'setup') return { state, commands: none };
      return { state: initialMatchState(event.config), commands: none };

    case 'reset':
      return { state: initialMatchState(state.config), commands: [{ kind: 'haltRobots' }] };

    case 'start':
      if (state.phase !== 'setup') return { state, commands: none };
      return halfKickoff(toKickoff({ ...state, half: 1, clockS: 0 }, state.config.kickoffFirst));

    case 'whistle':
      // R2018 §1.3 / 2026 §2.3.5: on the referee's command all robots start.
      if (state.phase !== 'kickoff') return { state, commands: none };
      return { state: { ...state, phase: 'playing' }, commands: [{ kind: 'releaseRobots' }] };

    case 'tick': {
      if (state.phase === 'playing') {
        const clockS = state.clockS + event.dtS;
        if (state.config.useTimers && clockS >= state.config.halfDurationS) {
          return endHalf({ ...state, clockS: state.config.halfDurationS });
        }
        return { state: { ...state, clockS }, commands: none };
      }
      if (state.phase === 'halftime') {
        const breakS = state.breakS + event.dtS;
        if (state.config.useTimers && breakS >= state.config.breakDurationS) {
          return startSecondHalf({ ...state, breakS: state.config.breakDurationS });
        }
        return { state: { ...state, breakS }, commands: none };
      }
      return { state, commands: none };
    }

    case 'neutralKickoff':
      if (state.phase !== 'playing' && state.phase !== 'kickoff') return { state, commands: none };
      return toKickoff(state, null);

    case 'goal': {
      if (state.phase !== 'playing') return { state, commands: none };
      const score = { ...state.score, [event.team]: state.score[event.team] + 1 };
      // R2018 §1.1: the game ends as soon as the goal difference reaches 10. (2026 §2.1.3 instead
      // trims the final score; see finalScore().)
      if (ruleSet === '2018' && Math.abs(score.home - score.away) >= 10) {
        return {
          state: {
            ...state,
            score,
            phase: 'finished',
            endReason: '10-goal difference (2018 rules)',
          },
          commands: [{ kind: 'haltRobots' }],
        };
      }
      // R2018 §1.6 / 2026 §2.4.1: the team scored against kicks off.
      return toKickoff({ ...state, score }, otherTeam(event.team));
    }

    case 'endHalf':
      if (state.phase !== 'playing' && state.phase !== 'kickoff') return { state, commands: none };
      return endHalf(state);

    case 'startSecondHalf':
      if (state.phase !== 'halftime') return { state, commands: none };
      return startSecondHalf(state);
  }
}

function toKickoff(state: MatchState, kickoffTeam: Team | null): MatchStep {
  return {
    state: { ...state, phase: 'kickoff', kickoffTeam },
    commands: [{ kind: 'haltRobots' }, { kind: 'placeForKickoff' }],
  };
}

/** A half's first kick-off also zeroes every team robot's gyro facing the opponent. */
function halfKickoff(step: MatchStep): MatchStep {
  return { state: step.state, commands: [...step.commands, { kind: 'zeroGyros' }] };
}

function endHalf(state: MatchState): MatchStep {
  if (state.half === 2) {
    return { state: { ...state, phase: 'finished' }, commands: [{ kind: 'haltRobots' }] };
  }
  return { state: { ...state, phase: 'halftime', breakS: 0 }, commands: [{ kind: 'haltRobots' }] };
}

/** R2018 §1.2 / 2026 §2.2.1: teams switch sides; the team not kicking off first does so now. */
function startSecondHalf(state: MatchState): MatchStep {
  return halfKickoff(
    toKickoff(
      { ...state, half: 2, clockS: 0, homeAttacks: otherGoal(state.config.homeAttacksFirst) },
      otherTeam(state.config.kickoffFirst),
    ),
  );
}

/** Score as it stands for the result: 2026 §2.1.3 trims it to at most a 10-goal difference. */
export function finalScore(state: MatchState, ruleSet: RuleSet): Record<Team, number> {
  const { home, away } = state.score;
  if (ruleSet !== '2026') return { home, away };
  if (home - away > 10) return { home: away + 10, away };
  if (away - home > 10) return { home, away: home + 10 };
  return { home, away };
}

/** Goal colour a team attacks in the current half. */
export function attackingGoal(state: MatchState, team: Team) {
  return team === 'home' ? state.homeAttacks : otherGoal(state.homeAttacks);
}
