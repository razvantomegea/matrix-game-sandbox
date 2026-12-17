import { describe, expect, it } from 'vitest';
import { createCombatState } from './combat';
import { COMBAT } from './config';
import { CHAIN_DELAY, chainExtension, strikeKinematics } from './strike-motion';

describe('strikeKinematics', () => {
  it('maps windup / snap / hold / recovery stage boundaries', () => {
    const state = createCombatState();
    state.action = 'punch';
    state.comboStep = 1;

    state.phase = 'windup';
    state.phaseDuration = COMBAT.strikeWindupSec;
    state.phaseTime = COMBAT.strikeWindupSec * 0.5;
    expect(strikeKinematics(state)).toMatchObject({
      stage: 'anticipation',
      stageT: 0.5,
    });

    state.phase = 'active';
    state.phaseDuration = COMBAT.strikeActiveSec;
    state.phaseTime = 0;
    expect(strikeKinematics(state).stage).toBe('snap');

    state.phaseTime = COMBAT.strikePeakFraction * COMBAT.strikeActiveSec;
    const atPeak = strikeKinematics(state);
    expect(atPeak.stage).toBe('hold');
    expect(atPeak.stageT).toBeCloseTo(0, 5);

    state.phaseTime = COMBAT.strikeActiveSec;
    expect(strikeKinematics(state).stage).toBe('hold');

    state.phase = 'recovery';
    state.phaseDuration = COMBAT.strikeRecoverySec;
    state.phaseTime = COMBAT.strikeRecoverySec * 0.25;
    expect(strikeKinematics(state)).toMatchObject({
      stage: 'recovery',
      stageT: 0.25,
    });

    state.phase = 'none';
    expect(strikeKinematics(state).stage).toBe('none');
  });
});

describe('chainExtension', () => {
  it('is 0 at delay, 1 at snapT=1, monotone, and pelvis leads distal', () => {
    expect(chainExtension(0.3, 0.3)).toBe(0);
    expect(chainExtension(1, CHAIN_DELAY.pelvis)).toBe(1);
    expect(chainExtension(1, CHAIN_DELAY.distal)).toBe(1);

    let prev = -1;
    for (let t = 0; t <= 1; t += 0.05) {
      const v = chainExtension(t, CHAIN_DELAY.shoulder);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }

    for (let t = 0; t <= 1; t += 0.05) {
      const pelvis = chainExtension(t, CHAIN_DELAY.pelvis);
      const spine = chainExtension(t, CHAIN_DELAY.spine);
      const shoulder = chainExtension(t, CHAIN_DELAY.shoulder);
      const distal = chainExtension(t, CHAIN_DELAY.distal);
      expect(pelvis).toBeGreaterThanOrEqual(spine - 1e-12);
      expect(spine).toBeGreaterThanOrEqual(shoulder - 1e-12);
      expect(shoulder).toBeGreaterThanOrEqual(distal - 1e-12);
    }
  });
});
