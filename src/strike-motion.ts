import { MathUtils } from 'three';
import type { CombatState } from './combat';
import { COMBAT } from './config';

export type StrikeStage = 'none' | 'anticipation' | 'snap' | 'hold' | 'recovery';

export const CHAIN_DELAY = {
  pelvis: 0,
  spine: 0.15,
  shoulder: 0.3,
  distal: 0.45,
} as const;

export interface StrikeKinematics {
  stage: StrikeStage;
  stageT: number;
  progress: number;
}

function easeOutExpo(x: number): number {
  return x >= 1 ? 1 : 1 - 2 ** (-10 * x);
}

export function chainExtension(snapT: number, delay: number): number {
  const denom = Math.max(1e-6, 1 - delay);
  return easeOutExpo(MathUtils.clamp((snapT - delay) / denom, 0, 1));
}

export function coil(anticipationT: number): number {
  return Math.sin(MathUtils.clamp(anticipationT, 0, 1) * Math.PI * 0.5);
}

export function strikeKinematics(state: CombatState): StrikeKinematics {
  if (state.action !== 'punch' && state.action !== 'kick') {
    return { stage: 'none', stageT: 0, progress: 0 };
  }

  const windup = state.action === 'kick' ? COMBAT.kickWindupSec : COMBAT.strikeWindupSec;
  const active = state.action === 'kick' ? COMBAT.kickActiveSec : COMBAT.strikeActiveSec;
  const recovery =
    state.action === 'kick'
      ? COMBAT.kickRecoverySec
      : state.comboStep >= COMBAT.comboSteps
        ? COMBAT.finisherRecoverySec
        : COMBAT.strikeRecoverySec;
  const total = windup + active + recovery;
  const peak = COMBAT.strikePeakFraction;

  let elapsed = 0;
  let stage: StrikeStage = 'none';
  let stageT = 0;

  if (state.phase === 'windup') {
    stage = 'anticipation';
    stageT = MathUtils.clamp(state.phaseTime / Math.max(1e-6, state.phaseDuration), 0, 1);
    elapsed = stageT * windup;
  } else if (state.phase === 'active') {
    const activeT = MathUtils.clamp(
      state.phaseTime / Math.max(1e-6, state.phaseDuration),
      0,
      1,
    );
    elapsed = windup + activeT * active;
    if (activeT < peak) {
      stage = 'snap';
      stageT = activeT / peak;
    } else {
      stage = 'hold';
      stageT = (activeT - peak) / Math.max(1e-6, 1 - peak);
    }
  } else if (state.phase === 'recovery') {
    stage = 'recovery';
    stageT = MathUtils.clamp(state.phaseTime / Math.max(1e-6, state.phaseDuration), 0, 1);
    elapsed = windup + active + stageT * recovery;
  }

  return {
    stage,
    stageT,
    progress: MathUtils.clamp(elapsed / Math.max(1e-6, total), 0, 1),
  };
}
