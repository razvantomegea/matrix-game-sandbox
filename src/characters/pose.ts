import { MathUtils, type Vector3 } from 'three';
import type { CombatState } from '../combat';
import type { Mode } from '../player';
import type { StuntState } from '../stunts';
import type { ProceduralHumanoidJoints } from './human-mesh';

export interface HumanoidPoseInput {
  pos: Vector3;
  yaw: number;
  pitch: number;
  roll?: number;
  horizontalSpeed: number;
  verticalVel: number;
  forwardMove?: number;
  strafeMove?: number;
  mode: Mode;
  wallSide?: -1 | 0 | 1;
  combat?: CombatState;
  bulletTimeActive?: boolean;
  stoppingBullets?: boolean;
  lookUp?: boolean;
  panicking?: boolean;
  aiming?: boolean;
  staggered?: boolean;
  stunt?: Readonly<StuntState>;
  vel?: Vector3;
  /** Wall-clock dt for strike-trail fade (R-12). */
  realDt?: number;
  /**
   * When false, leave `root.rotation.y` alone (carrier already owns yaw).
   * Defaults to true for civilians/standalone actors.
   */
  applyRootYaw?: boolean;
}

export type Euler3 = [number, number, number];
export type JointKey = Exclude<
  keyof ProceduralHumanoidJoints,
  'root' | 'leftHand' | 'rightHand'
>;

export const JOINT_KEYS: readonly JointKey[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'leftArm',
  'leftForeArm',
  'rightArm',
  'rightForeArm',
  'leftUpLeg',
  'leftLeg',
  'rightUpLeg',
  'rightLeg',
];

export type Pose = Record<JointKey, Euler3> & {
  hipsOffset: Euler3;
  bodyYaw: number;
  grip: [number, number];
};

export function createPose(): Pose {
  return {
    hipsOffset: [0, 0, 0],
    bodyYaw: 0,
    grip: [0, 0],
    hips: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    leftArm: [0, 0, 0],
    leftForeArm: [0, 0, 0],
    rightArm: [0, 0, 0],
    rightForeArm: [0, 0, 0],
    leftUpLeg: [0, 0, 0],
    leftLeg: [0, 0, 0],
    rightUpLeg: [0, 0, 0],
    rightLeg: [0, 0, 0],
  };
}

export function set(joint: Euler3, x: number, y = 0, z = 0): void {
  joint[0] = x;
  joint[1] = y;
  joint[2] = z;
}

export function blendTo(joint: Euler3, x: number, y: number, z: number, w: number): void {
  joint[0] = MathUtils.lerp(joint[0], x, w);
  joint[1] = MathUtils.lerp(joint[1], y, w);
  joint[2] = MathUtils.lerp(joint[2], z, w);
}
