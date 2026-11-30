import type { FieldEdition } from '@rcj/protocol';
import type { FieldSpec } from './types';

/**
 * Field specifications. Every value cites its source (docs/rules/README.md) or an
 * assumption id (docs/assumptions.md).
 *
 * R2018 = docs/rules/2018/rcj-soccer-rules-2018-draft-2017-12-16.pdf
 * F2026 = docs/rules/2026/field_specification.adoc
 */

// ASSUMPTION(A12): wall thickness is not specified; 2 cm used for physics and rendering.
const WALL_THICKNESS = 0.02;
// ASSUMPTION(A13): goal panel thickness is not specified; 1 cm used.
const GOAL_PANEL_THICKNESS = 0.01;
// ASSUMPTION(A15): "thin black marker" lines (centre circle) drawn 3 mm wide.
const THIN_MARKER = 0.003;

export const FIELD_2018: FieldSpec = {
  edition: '2018',
  playLength: 1.83, // R2018 §4.2: 122 cm by 183 cm
  playWidth: 1.22, // R2018 §4.2
  outerArea: 0.3, // R2018 §4.2: outer area of 30 cm width
  lineWidth: 0.02, // R2018 §4.5: lines have a width of 20 mm
  wall: { height: 0.22, thickness: WALL_THICKNESS }, // R2018 §4.3: 22 cm
  wedge: { base: 0.1, rise: 0.02, omitBehindGoals: false }, // R2018 §4.2: 10 cm base, 2 cm rise
  goal: {
    innerWidth: 0.6, // R2018 §4.4: 60 cm width
    innerHeight: 0.1, // R2018 §4.4: 10 cm high
    innerDepth: 0.074, // R2018 §4.4: 74 mm deep
    panelThickness: GOAL_PANEL_THICKNESS,
    hasRoof: false, // ASSUMPTION(A14): open top (R2018 §4.4 cross-bar "to prevent robots from entering")
    crossBarHeight: 0.02, // R2018 §4.4: cross-bar height 2 cm, exactly over the white line
  },
  penaltyArea: {
    depth: 0.3, // R2018 §4.8: 30 cm wide
    width: 0.9, // R2018 §4.8: 90 cm long
    cornerRadius: 0,
    lineColor: 'black', // R2018 §4.8: marked by a black line of 20 mm width
  },
  centerCircle: { diameter: 0.6, lineWidth: THIN_MARKER }, // R2018 §4.7: 60 cm
  neutralSpot: {
    diameter: 0.01, // R2018 §4.6: 1 cm
    distanceFromShortEdge: 0.45, // R2018 §4.6: 45 cm along the long edge
    lateralOffset: 0.3, // R2018 §4.6: aligned with each goal post (goal inner width / 2)
  },
  yellowGoalSide: 1, // ASSUMPTION(A16): yellow goal at +X
};

export const FIELD_2026: FieldSpec = {
  edition: '2026',
  playLength: 2.19, // F2026 §Dimensions: 158 cm by 219 cm
  playWidth: 1.58, // F2026 §Dimensions
  outerArea: 0.12, // F2026 §Dimensions: outer area of 12 cm in width
  lineWidth: 0.02, // F2026 §Floor: 20 mm (±10%)
  wall: { height: 0.22, thickness: WALL_THICKNESS }, // F2026 §Walls: 22 cm
  wedge: { base: 0.1, rise: 0.02, omitBehindGoals: true }, // F2026 §Dimensions: 10 cm base, 2±1 cm rise; goal should not contain the wedge
  goal: {
    innerWidth: 0.6, // F2026 §Goals: 60 cm wide
    innerHeight: 0.1, // F2026 §Goals: 10 cm high
    innerDepth: 0.074, // F2026 §Goals: 74 mm deep
    panelThickness: GOAL_PANEL_THICKNESS,
    hasRoof: false, // ASSUMPTION(A14): open top (2026 App. A kicker test puts the robot inside the goal)
    crossBarHeight: null, // F2026 §Goals: no cross-bar specified
  },
  penaltyArea: {
    depth: 0.25, // F2026 §Penalty areas: 25 cm wide
    width: 0.8, // F2026 §Penalty areas: 80 cm long
    cornerRadius: 0.15, // F2026 §Penalty areas: rounded front corners (15 cm radius)
    lineColor: 'white', // F2026 §Penalty areas: marked by a white line
  },
  centerCircle: { diameter: 0.6, lineWidth: THIN_MARKER }, // F2026 §Center circle: 60 cm
  neutralSpot: {
    diameter: 0.01, // F2026 §Neutral spots: 1 cm
    distanceFromShortEdge: 0.45, // F2026 §Neutral spots: 45 cm away from the short edge
    lateralOffset: 0.4, // F2026 §Neutral spots: aligned with the sides of the penalty areas
  },
  yellowGoalSide: 1, // ASSUMPTION(A16)
};

export function getFieldSpec(edition: FieldEdition): FieldSpec {
  return edition === '2018' ? FIELD_2018 : FIELD_2026;
}
