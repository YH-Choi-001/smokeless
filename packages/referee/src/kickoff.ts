import type { FieldSpec } from '@rcj/field-specs';
import type { GoalColor, MatchState, RobotPlacement, Team } from '@rcj/protocol';
import { attackingGoal } from './match';

/** Kick-off spacing (ASSUMPTION A28; the rules only constrain the defending team's distance). */
const KICKER_DISTANCE = 0.2;
const DEFENDER_DISTANCE = 0.45;
const DEFENDER_LATERAL = 0.25;
const GOALIE_FROM_GOAL_LINE = 0.35;

/**
 * Kick-off placement (R2018 §1.3, 2026 §2.3): every robot on its own half, facing the goal it
 * attacks. The kicking-off team's striker stands 20 cm from the ball; the other team's striker
 * stays outside the 30 cm centre circle (offset sideways so it never overlaps its goalie on the
 * short 2018 field); goalies stand in front of their own goal, never fully inside the penalty area.
 * The first robot of a team (lowest slot) is its striker, the second its goalie.
 */
export function kickoffPlacements(spec: FieldSpec, state: MatchState): RobotPlacement[] {
  const out: RobotPlacement[] = [];
  for (const team of ['home', 'away'] as Team[]) {
    const slots = state.config.teams.flatMap((t, slot) => (t === team ? [slot] : []));
    const attackSide = goalSide(spec, attackingGoal(state, team));
    const own = -attackSide; // own half is opposite the goal attacked
    const yaw = attackYaw(spec, state, team);
    const kicking = state.kickoffTeam === team;
    slots.forEach((slot, i) => {
      if (i === 0) {
        const pose = kicking
          ? { x: own * KICKER_DISTANCE, z: 0, yaw }
          : { x: own * DEFENDER_DISTANCE, z: DEFENDER_LATERAL, yaw };
        out.push({ slot, pose });
      } else {
        out.push({
          slot,
          pose: { x: own * (spec.playLength / 2 - GOALIE_FROM_GOAL_LINE), z: 0, yaw },
        });
      }
    });
  }
  return out;
}

/** Sim yaw of a robot facing the goal `team` attacks in the current half (sim yaw 0 faces +X). */
export function attackYaw(spec: FieldSpec, state: MatchState, team: Team): number {
  return goalSide(spec, attackingGoal(state, team)) > 0 ? 0 : Math.PI;
}

function goalSide(spec: FieldSpec, goal: GoalColor): 1 | -1 {
  return goal === 'yellow' ? spec.yellowGoalSide : spec.yellowGoalSide === 1 ? -1 : 1;
}
