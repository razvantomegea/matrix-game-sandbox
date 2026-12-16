import { describe, expect, it } from 'vitest';
import { TIME } from './config';
import { createTimeScale, tick, toggle } from './timescale';

describe('timescale', () => {
  it('eases world and player scales toward Bullet Time targets after 2 s real time', () => {
    const t = createTimeScale();
    expect(t.active).toBe(false);
    expect(t.world).toBe(1);
    expect(t.player).toBe(1);
    expect(t.focus).toBe(1);

    toggle(t);
    expect(t.active).toBe(true);

    for (let i = 0; i < 200; i += 1) {
      tick(t, 0.01);
    }

    expect(t.world).toBeCloseTo(TIME.worldSlow, 2);
    expect(t.player).toBeCloseTo(TIME.playerSlow, 2);
    expect(t.focus).toBeCloseTo(1 - 2 * TIME.drainPerSec, 4);
  });

  it('auto-disables Bullet Time when focus drains to 0 and refills afterward', () => {
    const t = createTimeScale();
    toggle(t);

    for (let i = 0; i < 1000; i += 1) {
      tick(t, 0.01);
    }

    expect(t.active).toBe(false);
    expect(t.focus).toBeGreaterThan(0);

    t.focus = 0.02;
    toggle(t);
    expect(t.active).toBe(false);

    tick(t, 1.0);
    expect(t.focus).toBeCloseTo(0.02 + TIME.refillPerSec, 5);
    expect(t.world).toBeGreaterThan(TIME.worldSlow);
  });

  it('refuses to toggle on when focus is 0.05 (< 0.1)', () => {
    const t = createTimeScale();
    t.focus = 0.05;
    const accepted = toggle(t);
    expect(accepted).toBe(false);
    expect(t.active).toBe(false);
  });
});
