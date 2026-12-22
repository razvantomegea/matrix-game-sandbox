import { MathUtils } from 'three';
import type { StuntKind } from '../stunts';
import { createPose, type Euler3, JOINT_KEYS, type JointKey, set } from './pose';

export interface StuntPose {
  joints: Record<JointKey, Euler3>;
  /** [pitch, yaw, roll] */
  flip: Euler3;
}

type Joints = Partial<Record<JointKey, number | Euler3>>;

interface Key {
  p: number;
  flip: Euler3;
  joints: Joints;
}

const TAU = 2 * Math.PI;

function legs(thigh: number, knee: number): Joints {
  return {
    leftUpLeg: thigh,
    rightUpLeg: thigh,
    leftLeg: knee,
    rightLeg: knee,
  };
}

function arms(upper: number, fore: number): Joints {
  return {
    leftArm: upper,
    rightArm: upper,
    leftForeArm: fore,
    rightForeArm: fore,
  };
}

const TUCK: Joints = {
  spine: -0.8,
  chest: -0.4,
  head: -0.6,
  ...legs(2.1, -2.3),
  ...arms(1.3, 1.8),
  leftArm: [1.3, 0, 0.1],
  rightArm: [1.3, 0, -0.1],
};

function rest(p: number, flip: Euler3 = [0, 0, 0]): Key {
  return { p, flip, joints: {} };
}

const SIDE_ROLL: readonly Key[] = [
  rest(0),
  {
    p: 0.15,
    flip: [-0.5, -1.2, 0],
    joints: {
      spine: -0.5,
      chest: -0.3,
      head: -0.4,
      leftUpLeg: 1.1,
      rightUpLeg: 0.8,
      leftLeg: -1.4,
      rightLeg: -1.2,
      ...arms(1.2, 0.8),
    },
  },
  { p: 0.35, flip: [-2.4, -1.57, 0], joints: TUCK },
  { p: 0.65, flip: [-4.9, -1.57, 0], joints: TUCK },
  {
    p: 0.85,
    flip: [-6.0, -0.8, 0],
    joints: {
      spine: -0.4,
      leftUpLeg: 1.3,
      rightUpLeg: 0.5,
      leftLeg: -1.7,
      rightLeg: -1.1,
      ...arms(0.5, 0.9),
    },
  },
  rest(1, [-TAU, 0, 0]),
];

const SLIDE_HOLD: Joints = {
  spine: -0.3,
  head: -0.3,
  rightUpLeg: 0.5,
  rightLeg: -0.1,
  leftUpLeg: 1.1,
  leftLeg: -2.0,
  rightArm: [-0.6, 0, 0.7],
  leftArm: [0.8, 0, -0.4],
  leftForeArm: 0.5,
  rightForeArm: 0.5,
};

const SLIDE: readonly Key[] = [
  rest(0),
  { p: 0.15, flip: [0.95, 0, 0], joints: SLIDE_HOLD },
  { p: 0.8, flip: [0.95, 0, 0], joints: SLIDE_HOLD },
  {
    p: 0.9,
    flip: [0.3, 0, 0],
    joints: {
      spine: -0.4,
      rightUpLeg: 0.9,
      rightLeg: -1.3,
      leftUpLeg: 0.6,
      leftLeg: -1.4,
      ...arms(0.4, 0.7),
    },
  },
  rest(1),
];

const LANDING_ROLL: readonly Key[] = SIDE_ROLL.map((key) => ({
  ...key,
  flip: [key.flip[0], 0, key.flip[2]],
}));

const WALL_FLIP: readonly Key[] = [
  rest(0),
  {
    p: 0.15,
    flip: [0.6, -1.57, 0],
    joints: {
      spine: 0.2,
      leftUpLeg: 0.3,
      leftLeg: -0.3,
      rightUpLeg: 0.9,
      rightLeg: -1.4,
      ...arms(2.6, 0.2),
    },
  },
  { p: 0.35, flip: [2.2, -1.57, 0], joints: TUCK },
  { p: 0.65, flip: [4.6, -1.57, 0], joints: TUCK },
  {
    p: 0.85,
    flip: [5.9, -1.57, 0],
    joints: {
      ...legs(0.7, -0.7),
      ...arms(0.9, 0.4),
      leftArm: [0.9, 0, -0.5],
      rightArm: [0.9, 0, 0.5],
    },
  },
  rest(1, [TAU, 0, 0]),
];

const TWIST_SHAPE: Joints = {
  leftUpLeg: 0.2,
  leftLeg: -0.3,
  rightUpLeg: 0.5,
  rightLeg: -0.8,
  ...arms(0.6, 1.9),
  leftArm: [0.6, 0, 0.1],
  rightArm: [0.6, 0, -0.1],
};

const AERIAL_TWIST: readonly Key[] = [
  rest(0),
  { p: 0.2, flip: [-0.5, -0.8, 0], joints: TWIST_SHAPE },
  { p: 0.5, flip: [-0.9, -3.6, 0], joints: TWIST_SHAPE },
  {
    p: 0.8,
    flip: [-0.4, -5.6, 0],
    joints: {
      leftUpLeg: 0.4,
      leftLeg: -0.5,
      rightUpLeg: 0.2,
      rightLeg: -0.4,
      leftArm: [0.2, 0, -1.2],
      rightArm: [0.2, 0, 1.2],
      leftForeArm: 0.2,
      rightForeArm: 0.2,
    },
  },
  rest(1, [0, -TAU, 0]),
];

const SWEEP_SHAPE: Joints = {
  spine: -0.5,
  head: 0.3,
  leftUpLeg: 1.9,
  leftLeg: -2.3,
  rightUpLeg: [0.3, 0, 1.2],
  rightLeg: 0,
  leftArm: [0.9, 0, -0.3],
  rightArm: [0.6, 0, 0.9],
  leftForeArm: 0.4,
  rightForeArm: 0.4,
};

const SWEEP: readonly Key[] = [
  rest(0),
  { p: 0.2, flip: [0, -0.6, 0], joints: SWEEP_SHAPE },
  { p: 0.35, flip: [0, -1.6, 0], joints: SWEEP_SHAPE },
  { p: 0.7, flip: [0, -5.4, 0], joints: SWEEP_SHAPE },
  {
    p: 0.85,
    flip: [0, -6.1, 0],
    joints: {
      spine: -0.3,
      leftUpLeg: 1.0,
      leftLeg: -1.3,
      rightUpLeg: [0.4, 0, 0.4],
      rightLeg: -0.6,
      ...arms(0.3, 0.5),
    },
  },
  rest(1, [0, -TAU, 0]),
];

const TABLES: Record<StuntKind, readonly Key[]> = {
  sideRoll: SIDE_ROLL,
  slide: SLIDE,
  landingRoll: LANDING_ROLL,
  wallFlip: WALL_FLIP,
  aerialTwist: AERIAL_TWIST,
  sweep: SWEEP,
};

const MIRRORED: Record<JointKey, JointKey> = {
  hips: 'hips',
  spine: 'spine',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  leftArm: 'rightArm',
  leftForeArm: 'rightForeArm',
  rightArm: 'leftArm',
  rightForeArm: 'leftForeArm',
  leftUpLeg: 'rightUpLeg',
  leftLeg: 'rightLeg',
  rightUpLeg: 'leftUpLeg',
  rightLeg: 'leftLeg',
};

const ZERO_JOINT: Readonly<Euler3> = [0, 0, 0];

function angles(value: number | Euler3 | undefined): Readonly<Euler3> {
  if (value === undefined) return ZERO_JOINT;
  return typeof value === 'number' ? [value, 0, 0] : value;
}

export function createStuntPose(): StuntPose {
  return { joints: createPose(), flip: [0, 0, 0] };
}

export function sampleStuntPose(
  out: StuntPose,
  kind: StuntKind,
  p: number,
  side: -1 | 1,
): void {
  const keys = TABLES[kind];
  const next = keys.findIndex((key) => key.p >= p);
  const to = keys[next < 0 ? keys.length - 1 : Math.max(1, next)];
  const from = keys[next < 0 ? keys.length - 2 : Math.max(1, next) - 1];
  if (!from || !to) return;
  const t = MathUtils.clamp((p - from.p) / (to.p - from.p), 0, 1);
  const eased = MathUtils.smoothstep(t, 0, 1);

  for (const key of JOINT_KEYS) {
    const source = side === 1 ? key : MIRRORED[key];
    const a = angles(from.joints[source]);
    const b = angles(to.joints[source]);
    set(
      out.joints[key],
      MathUtils.lerp(a[0], b[0], eased),
      0 + side * MathUtils.lerp(a[1], b[1], eased),
      0 + side * MathUtils.lerp(a[2], b[2], eased),
    );
  }
  set(
    out.flip,
    MathUtils.lerp(from.flip[0], to.flip[0], t),
    0 + side * MathUtils.lerp(from.flip[1], to.flip[1], t),
    0 + side * MathUtils.lerp(from.flip[2], to.flip[2], t),
  );
}

export function stuntWeight(p: number): number {
  return MathUtils.smoothstep(p, 0, 0.12) * (1 - MathUtils.smoothstep(p, 0.88, 1));
}
