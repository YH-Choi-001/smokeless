import type { FieldEdition, GoalColor } from '@rcj/protocol';

/** All lengths in metres, masses in kilograms (CLAUDE.md §4: SI internally). */
export interface FieldSpec {
  edition: FieldEdition;
  /** Playing field length (along world X), to the outer edge of the boundary line. */
  playLength: number;
  /** Playing field width (along world Z), to the outer edge of the boundary line. */
  playWidth: number;
  /** Width of the outer area between the boundary line and the walls. */
  outerArea: number;
  /** Width of painted lines (boundary, penalty area). The line is part of the area it bounds. */
  lineWidth: number;
  wall: { height: number; thickness: number };
  wedge: {
    /** Horizontal extent from the wall into the field. */
    base: number;
    /** Height at the wall. */
    rise: number;
    /** 2026: "the goal should not contain the wedge" → wedge omitted behind the goal. */
    omitBehindGoals: boolean;
  };
  goal: {
    innerWidth: number;
    innerHeight: number;
    innerDepth: number;
    panelThickness: number;
    hasRoof: boolean;
    /** 2018: 2 cm cross-bar on top of the mouth, over the white line. null = none. */
    crossBarHeight: number | null;
  };
  penaltyArea: {
    /** Extent from the goal line into the field. */
    depth: number;
    /** Extent along the goal line. */
    width: number;
    /** Radius of the rounded front corners, to the outer edge of the line (0 = square). */
    cornerRadius: number;
    lineColor: 'white' | 'black';
  };
  centerCircle: { diameter: number; lineWidth: number };
  neutralSpot: {
    diameter: number;
    /** Distance from the short edge (goal line) of the playing field. */
    distanceFromShortEdge: number;
    /** Lateral offset (|z|) of the four corner spots. */
    lateralOffset: number;
  };
  /** Which end (+X or −X) the yellow goal is at. */
  yellowGoalSide: 1 | -1;
}

export type MarkingColor = 'carpet' | 'white' | 'black';

export type SurfaceMaterial = 'carpet' | 'wall' | 'goal-yellow' | 'goal-blue' | 'goal-exterior';

export type PhysicsMaterialId = 'carpet' | 'wall' | 'goal' | 'ball' | 'robot' | 'skid' | 'drum';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type BoxFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

export type ColliderTag = { kind: 'goalBack'; goal: GoalColor };

interface PrimitiveBase {
  id: string;
  surface: SurfaceMaterial;
  physics: PhysicsMaterialId;
  tag?: ColliderTag;
}

/** Axis-aligned box. */
export interface BoxPrimitive extends PrimitiveBase {
  kind: 'box';
  center: Vec3;
  halfExtents: Vec3;
  /** Per-face render overrides (e.g. coloured goal interior faces). */
  faceSurfaces?: Partial<Record<BoxFace, SurfaceMaterial>>;
}

/** Convex polyhedron given by its vertices (used for wedges). */
export interface ConvexPrimitive extends PrimitiveBase {
  kind: 'convex';
  vertices: Vec3[];
  /** Outward-facing triangles (indices into `vertices`), for rendering. */
  triangles: [number, number, number][];
}

export type SolidPrimitive = BoxPrimitive | ConvexPrimitive;

export interface FieldGeometry {
  spec: FieldSpec;
  /** Total floor extent inside the walls (playing field + outer area). */
  innerLength: number;
  innerWidth: number;
  solids: SolidPrimitive[];
}
