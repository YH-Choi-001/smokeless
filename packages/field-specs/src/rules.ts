import type { RuleSet } from '@rcj/protocol';

/** Robot limits per rule set (Lightweight / Infrared sub-league). */
export interface RobotLimits {
  diameter: number;
  height: number;
  mass: number;
  /** Max depth the ball may enter the robot's convex hull. */
  captureZoneDepth: number;
}

export const ROBOT_LIMITS: Record<RuleSet, RobotLimits> = {
  // R2018 §8.2.1 (Soccer Lightweight column)
  '2018': { diameter: 0.22, height: 0.22, mass: 1.1, captureZoneDepth: 0.03 },
  // 2026 rules §6.2.A.1 (Soccer Infrared column)
  '2026': { diameter: 0.22, height: 0.22, mass: 1.5, captureZoneDepth: 0.015 },
};

export function getRobotLimits(ruleSet: RuleSet): RobotLimits {
  return ROBOT_LIMITS[ruleSet];
}
