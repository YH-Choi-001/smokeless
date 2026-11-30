/** Number of robot slots (CLAUDE.md R3). */
export const ROBOT_SLOTS = 4;

export type MotorSpeeds = [lf: number, rf: number, rb: number, lb: number];

/** Actuator outputs of one robot, in student units (Jason API). */
export interface RobotCommand {
  /** Motor speeds in [−255, 255], index order LF, RF, RB, LB (Jason `mtr_idx_t`). */
  motors: MotorSpeeds;
  /** Kicker solenoid energised (extended). A kick fires on the rising edge. */
  kicker: boolean;
  /** Dribbler speed in [0, 255]. */
  dribbler: number;
}

export const IDLE_COMMAND: RobotCommand = { motors: [0, 0, 0, 0], kicker: false, dribbler: 0 };

/** Robot pose on the floor: position (m) and sim yaw (rad, CCW+ about +Y; 0 = facing +X). */
export interface RobotPose {
  x: number;
  z: number;
  yaw: number;
}

export interface RobotPlacement {
  slot: number;
  pose: RobotPose;
}
