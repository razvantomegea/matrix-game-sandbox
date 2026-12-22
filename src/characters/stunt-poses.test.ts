import { describe, expect, it } from 'vitest';
import type { StuntKind } from '../stunts';
import { JOINT_KEYS, type JointKey } from './pose';
import {
  createStuntPose,
  type StuntPose,
  sampleStuntPose,
  stuntWeight,
} from './stunt-poses';

const KINDS: readonly StuntKind[] = [
  'sideRoll',
  'slide',
  'landingRoll',
  'wallFlip',
  'aerialTwist',
  'sweep',
];

function sample(kind: StuntKind, p: number, side: -1 | 1 = 1): StuntPose {
  const out = createStuntPose();
  sampleStuntPose(out, kind, p, side);
  return out;
}

function expectWithin(value: number, min: number, max: number): void {
  expect(value).toBeGreaterThanOrEqual(min - 1e-9);
  expect(value).toBeLessThanOrEqual(max + 1e-9);
}

const OPPOSITE: Partial<Record<JointKey, JointKey>> = {
  leftArm: 'rightArm',
  rightArm: 'leftArm',
  leftForeArm: 'rightForeArm',
  rightForeArm: 'leftForeArm',
  leftUpLeg: 'rightUpLeg',
  rightUpLeg: 'leftUpLeg',
  leftLeg: 'rightLeg',
  rightLeg: 'leftLeg',
};

describe.each(KINDS)('%s pose', (kind) => {
  it('stays within joint limits', () => {
    for (let n = 0; n <= 100; n += 1) {
      const { joints } = sample(kind, n / 100);
      for (const leg of [joints.leftUpLeg, joints.rightUpLeg]) {
        expectWithin(leg[0], -0.7, 2.3);
      }
      for (const knee of [joints.leftLeg, joints.rightLeg]) {
        expectWithin(knee[0], -2.5, 0);
      }
      for (const fore of [joints.leftForeArm, joints.rightForeArm]) {
        expectWithin(fore[0], 0, 2.4);
      }
      for (const trunk of [joints.spine, joints.chest]) {
        expectWithin(trunk[0], -0.9, 0.6);
      }
    }
  });

  it('ends on a whole turn and never jumps', () => {
    for (const angle of sample(kind, 1).flip) {
      expect(
        Math.abs(angle / (2 * Math.PI) - Math.round(angle / (2 * Math.PI))),
      ).toBeLessThan(1e-9);
    }
    for (let n = 1; n <= 100; n += 1) {
      const before = sample(kind, (n - 1) / 100).flip;
      const after = sample(kind, n / 100).flip;
      for (const axis of [0, 1, 2] as const) {
        expect(Math.abs(after[axis] - before[axis])).toBeLessThanOrEqual(0.35);
      }
    }
  });

  it('mirrors for the other side', () => {
    const right = sample(kind, 0.3, 1);
    const left = sample(kind, 0.3, -1);
    expect(left.flip).toEqual([right.flip[0], 0 - right.flip[1], 0 - right.flip[2]]);
    for (const key of JOINT_KEYS) {
      const [x, y, z] = right.joints[OPPOSITE[key] ?? key];
      expect(left.joints[key]).toEqual([x, 0 - y, 0 - z]);
    }
  });
});

describe('stunt weight', () => {
  it('fades in and out at the ends', () => {
    expect(stuntWeight(0)).toBe(0);
    expect(stuntWeight(0.12)).toBe(1);
    expect(stuntWeight(0.5)).toBe(1);
    expect(stuntWeight(0.88)).toBe(1);
    expect(stuntWeight(1)).toBe(0);
  });
});
