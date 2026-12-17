import { describe, expect, it } from 'vitest';
import {
  advanceStride,
  cadence,
  dutyFactor,
  LEG_LEN,
  legAngles,
  type StrideState,
} from './locomotion';

describe('locomotion no-slip stride', () => {
  it('keeps planted-foot mean slip ≤ 5% of speed for sampled velocities', () => {
    const speeds = [1.15, 1.5, 5, 7, 16];
    const dt = 1 / 240;

    for (const v of speeds) {
      const stride: StrideState = { phase: 0 };
      const duty = dutyFactor(v);
      const stanceSpan = Math.PI * 2 * duty;
      let slipAccum = 0;
      let slipSamples = 0;
      let prevFootWorld: number | null = null;
      let bodyTravel = 0;

      for (let i = 0; i < 2000; i += 1) {
        const before = stride.phase;
        const { thigh } = legAngles(before, v, LEG_LEN);
        const forwardOffset = Math.sin(thigh) * LEG_LEN;
        const footWorld = bodyTravel + forwardOffset;
        const inStance = before < stanceSpan;

        if (prevFootWorld !== null && inStance) {
          const footVel = (footWorld - prevFootWorld) / dt;
          slipAccum += Math.abs(footVel);
          slipSamples += 1;
        }

        prevFootWorld = inStance ? footWorld : null;
        advanceStride(stride, v, dt);
        bodyTravel += v * dt;
      }

      expect(slipSamples).toBeGreaterThan(10);
      const meanSlip = slipAccum / slipSamples;
      expect(meanSlip).toBeLessThanOrEqual(0.05 * v + 1e-3);
    }
  });

  it('keeps S/legLen ≤ 0.75 and never NaN across 0..16 m/s', () => {
    for (let v = 0; v <= 16; v += 0.25) {
      const duty = dutyFactor(v);
      const cad = cadence(v);
      const S = (v * duty) / cad;
      expect(S / LEG_LEN).toBeLessThanOrEqual(0.75);
      for (let p = 0; p < Math.PI * 2; p += 0.2) {
        const { thigh, knee } = legAngles(p, v, LEG_LEN);
        expect(Number.isFinite(thigh)).toBe(true);
        expect(Number.isFinite(knee)).toBe(true);
      }
    }
  });

  it('uses a stance span of 2π·duty of the cycle', () => {
    for (const v of [1.5, 7, 16]) {
      const duty = dutyFactor(v);
      const stanceSpan = Math.PI * 2 * duty;
      const midStance = stanceSpan * 0.5;
      const midSwing = stanceSpan + (Math.PI * 2 - stanceSpan) * 0.5;
      expect(legAngles(midStance, v).knee).toBe(0);
      expect(legAngles(midSwing, v).knee).toBeLessThan(0);
    }
  });
});
