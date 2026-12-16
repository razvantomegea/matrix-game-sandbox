import { describe, expect, it } from 'vitest';
import { LOOP } from './config';
import { createLoop } from './loop';

describe('createLoop', () => {
  it('runs 6 fixed steps for a 0.05 s frame at 120 Hz', () => {
    const dts: number[] = [];
    const loop = createLoop(
      (dt) => {
        dts.push(dt);
      },
      LOOP.fixedDt,
      LOOP.maxFrameSec,
    );

    const steps = loop.advance(0.05);
    expect(steps).toBe(6);
    expect(dts).toHaveLength(6);
    expect(dts[0]).toBeCloseTo(1 / 120, 8);
    expect(loop.alpha).toBeCloseTo(0, 6);
  });

  it('caps a 1.0 s frame gap at maxFrameSec (30 steps)', () => {
    let count = 0;
    const loop = createLoop(
      () => {
        count += 1;
      },
      LOOP.fixedDt,
      LOOP.maxFrameSec,
    );

    const steps = loop.advance(1.0);
    expect(steps).toBe(30);
    expect(count).toBe(30);
  });

  it('accumulates sub-step frame time into alpha (~0.48 for 0.004 s)', () => {
    let count = 0;
    const loop = createLoop(
      () => {
        count += 1;
      },
      LOOP.fixedDt,
      LOOP.maxFrameSec,
    );

    const steps = loop.advance(0.004);
    expect(steps).toBe(0);
    expect(count).toBe(0);
    expect(loop.alpha).toBeCloseTo(0.48, 5);
  });
});
