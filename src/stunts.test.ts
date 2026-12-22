import { describe, expect, it } from 'vitest';
import { LOOP, PLAYER } from './config';
import {
  copyStuntState,
  createStuntState,
  endStunt,
  type StuntKind,
  type StuntState,
  startStunt,
  stuntEyeDrop,
  stuntHitHeight,
  stuntProgress,
  stuntSpeed,
} from './stunts';

function started(kind: StuntKind, entrySpeed = 0): StuntState {
  const s = createStuntState();
  startStunt(s, kind, 1, 0, 1, entrySpeed);
  return s;
}

function distance(s: StuntState, durationSec: number): number {
  let total = 0;
  const steps = Math.round(durationSec / LOOP.fixedDt);
  for (let n = 0; n < steps; n += 1) {
    s.time += LOOP.fixedDt;
    total += stuntSpeed(s) * LOOP.fixedDt;
  }
  return total;
}

describe('stunt travel', () => {
  it('side roll covers 3.6 m', () => {
    expect(Math.abs(distance(started('sideRoll'), 0.55) - 3.6)).toBeLessThan(0.1);
  });

  it('slide from sprint speed covers 8.05 m', () => {
    expect(Math.abs(distance(started('slide', 16), 0.7) - 8.05)).toBeLessThan(0.15);
  });

  it('landing roll never starts slower than 6 m/s', () => {
    expect(stuntSpeed(started('landingRoll', 1))).toBe(6);
  });

  it('sweep does not travel', () => {
    expect(stuntSpeed(started('sweep', 16))).toBe(0);
  });
});

describe('low profile', () => {
  it('slide is low only in its middle', () => {
    const s = started('slide', 16);
    s.time = 0.35;
    expect(stuntHitHeight(s)).toBe(0.8);
    s.time = 0.035;
    expect(stuntHitHeight(s)).toBe(1.85);
    expect(stuntHitHeight(createStuntState())).toBe(PLAYER.bodyHeight);
  });

  it('air stunts keep the standing height and eye', () => {
    const s = started('aerialTwist');
    s.time = 0.3;
    expect(stuntHitHeight(s)).toBe(1.85);
    expect(stuntEyeDrop(s)).toBe(0);
  });

  it('eye drop peaks halfway through a slide', () => {
    const s = started('slide', 16);
    s.time = 0.35;
    expect(stuntEyeDrop(s)).toBeCloseTo(0.9);
    expect(stuntEyeDrop(createStuntState())).toBe(0);
  });
});

describe('stunt state', () => {
  it('copy is independent of its source', () => {
    const source = started('slide', 16);
    const copy = createStuntState();
    copyStuntState(copy, source);
    const snapshot = { ...copy };
    source.kind = 'sweep';
    source.time = 0.2;
    source.queued = true;
    expect(copy).toEqual(snapshot);
  });

  it('end returns the queued press and clears it', () => {
    const s = started('slide', 16);
    s.time = 0.5;
    s.queued = true;
    expect(endStunt(s)).toBe(true);
    expect(s).toMatchObject({ kind: null, time: 0, queued: false });
    expect(stuntProgress(s)).toBe(0);
    expect(endStunt(s)).toBe(false);
  });

  it('start keeps the per-jump and blocked flags', () => {
    const s = createStuntState();
    s.twistUsed = true;
    s.blocked = true;
    s.queued = true;
    s.landingArmed = true;
    s.sweepHitDone = true;
    startStunt(s, 'sweep', 0, -1, -1, 0);
    expect(s).toMatchObject({
      twistUsed: true,
      blocked: true,
      queued: false,
      landingArmed: false,
      sweepHitDone: false,
    });
  });
});
