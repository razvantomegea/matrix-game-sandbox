import { MathUtils } from 'three';
import type { CombatState } from '../combat';
import { COMBAT } from '../config';
import {
  CHAIN_DELAY,
  chainExtension,
  coil,
  type StrikeKinematics,
} from '../strike-motion';
import type { Euler3, JointKey, Pose } from './pose';
import { set } from './pose';

export interface MartialContext {
  combat: CombatState;
  kin: StrikeKinematics;
  stanceActive: boolean;
  bulletTime: boolean;
  forwardMove: number;
  strafeMove: number;
  clock: number;
}

type JointTarget = Partial<Record<JointKey, Euler3>> & {
  hipsOffset?: Euler3;
  bodyYaw?: number;
  grip?: [number, number];
};

const STANCE: JointTarget = {
  hips: [0, -0.6, 0],
  neck: [0, 0.45, 0],
  leftArm: [1.0, 0, 0],
  leftForeArm: [0.6, 0, 0],
  rightArm: [0.7, 0, 0.25],
  rightForeArm: [2.0, 0, 0],
  leftUpLeg: [0.3, 0, 0],
  rightUpLeg: [-0.15, 0, 0],
  leftLeg: [-0.45, 0, 0],
  rightLeg: [-0.45, 0, 0],
  hipsOffset: [0, -0.06, 0],
  grip: [0.2, 0.7],
};

const GUARD: JointTarget = {
  hips: [0, -0.35, 0],
  leftArm: [1.25, 0, 0.15],
  leftForeArm: [1.35, 0, 0],
  rightArm: [0.9, 0, 0.1],
  rightForeArm: [1.9, 0, 0],
  head: [0.1, 0, 0],
  grip: [0.3, 0.5],
};

type MoveKey = 'jab' | 'cross' | 'elbow' | 'backfist' | 'push' | 'roundhouse';

const MOVES: Record<MoveKey, { coil: JointTarget; peak: JointTarget }> = {
  jab: {
    coil: {
      hips: [0, -0.5, 0],
      leftArm: [1.0, 0, 0],
      leftForeArm: [1.3, 0, 0],
    },
    peak: {
      hips: [0, -0.75, 0],
      spine: [0, -0.1, 0],
      chest: [0, 0, 0.08],
      leftArm: [1.55, 0, 0],
      leftForeArm: [0.05, 0, 0],
      rightLeg: [0, 0.25, 0],
      grip: [1, 0.7],
    },
  },
  cross: {
    coil: {
      hips: [0, -0.75, 0],
      spine: [0, -0.1, 0],
    },
    peak: {
      hips: [0, 0.25, 0],
      spine: [0, 0.25, 0],
      chest: [0, 0.15, 0],
      rightArm: [1.55, 0, 0],
      rightForeArm: [0.05, 0, 0],
      rightLeg: [0, 0.6, 0],
      rightUpLeg: [0, 0.3, 0],
      hipsOffset: [0, -0.06, -0.08],
      grip: [0.8, 1],
    },
  },
  elbow: {
    coil: {
      hips: [0, -0.3, 0],
      spine: [0, 0.1, 0],
    },
    peak: {
      hips: [0, -0.75, 0],
      spine: [0, -0.3, 0],
      chest: [0, -0.2, 0],
      leftArm: [1.5, 0, -1.35],
      leftForeArm: [2.4, 0, 0],
      leftUpLeg: [0.55, 0, 0],
      hipsOffset: [0, -0.06, -0.22],
    },
  },
  backfist: {
    coil: {
      hips: [0, 0.4, 0],
    },
    peak: {
      bodyYaw: -Math.PI * 2,
      rightArm: [1.4, 0, 1.3],
      rightForeArm: [0.2, 0, 0],
    },
  },
  push: {
    coil: {
      rightUpLeg: [1.7, 0, 0],
      rightLeg: [-2.0, 0, 0],
    },
    peak: {
      rightUpLeg: [1.45, 0, 0],
      rightLeg: [-0.05, 0, 0],
      spine: [0.38, 0, 0],
      hipsOffset: [0, -0.06, 0.04],
      leftLeg: [-0.25, 0, 0],
    },
  },
  roundhouse: {
    coil: {
      rightUpLeg: [1.3, 0, 0.6],
      rightLeg: [-2.1, 0, 0],
      bodyYaw: 0.4,
    },
    peak: {
      bodyYaw: 1.57,
      leftLeg: [0, -0.79, 0],
      rightUpLeg: [1.5, 0, 1.2],
      rightLeg: [-0.1, 0, 0],
      spine: [0, 0, -0.5],
      leftArm: [-0.4, 0, -0.6],
    },
  },
};

const PELVIS_KEYS = new Set<string>(['hips', 'hipsOffset', 'bodyYaw']);
const SPINE_KEYS = new Set<string>(['spine', 'chest', 'neck', 'head']);
const SHOULDER_KEYS = new Set<string>(['leftArm', 'rightArm', 'leftUpLeg', 'rightUpLeg']);
const DISTAL_KEYS = new Set<string>([
  'leftForeArm',
  'rightForeArm',
  'leftLeg',
  'rightLeg',
  'grip',
]);

function delayFor(key: string): number {
  if (PELVIS_KEYS.has(key)) return CHAIN_DELAY.pelvis;
  if (SPINE_KEYS.has(key)) return CHAIN_DELAY.spine;
  if (SHOULDER_KEYS.has(key)) return CHAIN_DELAY.shoulder;
  if (DISTAL_KEYS.has(key)) return CHAIN_DELAY.distal;
  return CHAIN_DELAY.pelvis;
}

function readEuler(target: JointTarget, key: JointKey, fallback: Euler3): Euler3 {
  return target[key] ?? fallback;
}

function applyTarget(pose: Pose, target: JointTarget): void {
  for (const key of Object.keys(target) as (keyof JointTarget)[]) {
    if (key === 'hipsOffset' && target.hipsOffset) {
      set(
        pose.hipsOffset,
        target.hipsOffset[0],
        target.hipsOffset[1],
        target.hipsOffset[2],
      );
    } else if (key === 'bodyYaw' && target.bodyYaw !== undefined) {
      pose.bodyYaw = target.bodyYaw;
    } else if (key === 'grip' && target.grip) {
      pose.grip[0] = target.grip[0];
      pose.grip[1] = target.grip[1];
    } else if (key !== 'hipsOffset' && key !== 'bodyYaw' && key !== 'grip') {
      const e = target[key];
      if (e) set(pose[key], e[0], e[1], e[2]);
    }
  }
}

function lerpEuler(a: Euler3, b: Euler3, t: number): Euler3 {
  return [
    MathUtils.lerp(a[0], b[0], t),
    MathUtils.lerp(a[1], b[1], t),
    MathUtils.lerp(a[2], b[2], t),
  ];
}

function lerpTargets(
  pose: Pose,
  from: JointTarget,
  to: JointTarget,
  amountFor: (key: string) => number,
  base: JointTarget,
): void {
  const keys = new Set([...Object.keys(from), ...Object.keys(to), ...Object.keys(base)]);
  for (const key of keys) {
    const t = amountFor(key);
    if (key === 'bodyYaw') {
      const a = from.bodyYaw ?? base.bodyYaw ?? 0;
      const b = to.bodyYaw ?? base.bodyYaw ?? a;
      pose.bodyYaw = MathUtils.lerp(a, b, t);
      continue;
    }
    if (key === 'grip') {
      const a = from.grip ?? base.grip ?? pose.grip;
      const b = to.grip ?? base.grip ?? a;
      pose.grip[0] = MathUtils.lerp(a[0], b[0], t);
      pose.grip[1] = MathUtils.lerp(a[1], b[1], t);
      continue;
    }
    if (key === 'hipsOffset') {
      const a = from.hipsOffset ?? base.hipsOffset ?? ([0, 0, 0] as Euler3);
      const b = to.hipsOffset ?? base.hipsOffset ?? a;
      const e = lerpEuler(a, b, t);
      set(pose.hipsOffset, e[0], e[1], e[2]);
      continue;
    }
    const joint = key as JointKey;
    const a = readEuler(from, joint, readEuler(base, joint, [0, 0, 0]));
    const b = readEuler(to, joint, readEuler(base, joint, a));
    const e = lerpEuler(a, b, t);
    set(pose[joint], e[0], e[1], e[2]);
  }
}

function moveFor(combat: CombatState): { coil: JointTarget; peak: JointTarget } | null {
  if (combat.action === 'kick') {
    return combat.kickVariant === 'roundhouse' ? MOVES.roundhouse : MOVES.push;
  }
  if (combat.action !== 'punch') return null;
  if (combat.comboStep >= COMBAT.comboSteps) return MOVES.backfist;
  if (combat.comboStep === 1) return MOVES.jab;
  if (combat.comboStep === 2) return MOVES.cross;
  if (combat.comboStep === 3) return MOVES.elbow;
  return MOVES.jab;
}

function applyStance(pose: Pose): void {
  applyTarget(pose, STANCE);
}

function applyGuard(pose: Pose): void {
  applyTarget(pose, { ...STANCE, ...GUARD });
}

function applyParry(pose: Pose, combat: CombatState): void {
  applyGuard(pose);
  const p = 1 - MathUtils.clamp(combat.parryFlashTimer / 0.28, 0, 1);
  pose.leftArm[2] = MathUtils.lerp(pose.leftArm[2], 0.35, p);
  pose.leftForeArm[0] = MathUtils.lerp(pose.leftForeArm[0], 1.1, p);
  pose.grip[0] = MathUtils.lerp(pose.grip[0], 0, p);
  pose.hipsOffset[0] = MathUtils.lerp(pose.hipsOffset[0], 0.08, p);
  pose.spine[2] = MathUtils.lerp(pose.spine[2], 0.15, p);
  pose.head[2] = MathUtils.lerp(pose.head[2], -0.1, p);
}

function applyBulletDodgeLean(pose: Pose, ctx: MartialContext): void {
  pose.spine[0] += 0.35 + 0.35 * MathUtils.clamp(-ctx.forwardMove, 0, 1);
  pose.spine[2] += -0.55 * MathUtils.clamp(ctx.strafeMove, -1, 1);
}

function applyBulletDodge(pose: Pose, ctx: MartialContext): void {
  pose.spine[0] = 0.35 + 0.35 * MathUtils.clamp(-ctx.forwardMove, 0, 1);
  pose.spine[2] = -0.55 * MathUtils.clamp(ctx.strafeMove, -1, 1);
  // Outward: left arm −z, right arm +z (matches idle ±0.08).
  set(pose.leftArm, -0.5, 0, -0.9);
  set(pose.rightArm, -0.5, 0, 0.9);
}

/** Idle breath clock rate at hs=0 (`human-rig` advances clock by `(2.2 + 0.9·hs)·dt`). */
const IDLE_CLOCK_RATE = 2.2;

export function applyMartialArtsPose(pose: Pose, ctx: MartialContext): void {
  const { combat, kin } = ctx;
  let combatPose = false;

  if (combat.parryFlashTimer > 0) {
    applyParry(pose, combat);
    combatPose = true;
  } else if (combat.guarding) {
    applyGuard(pose);
    combatPose = true;
  } else {
    const move = moveFor(combat);
    if (move && kin.stage !== 'none') {
      if (kin.stage === 'anticipation') {
        const c = coil(kin.stageT);
        lerpTargets(pose, STANCE, move.coil, () => c, STANCE);
      } else if (kin.stage === 'snap') {
        lerpTargets(
          pose,
          move.coil,
          { ...STANCE, ...move.peak },
          (key) => chainExtension(kin.stageT, delayFor(key)),
          STANCE,
        );
        if (combat.action === 'punch' && combat.comboStep >= COMBAT.comboSteps) {
          // Spot early in spin direction (bodyYaw → −2π); settle to 0 by peak.
          const lead = MathUtils.clamp(kin.stageT + 0.2, 0, 1);
          pose.neck[1] = MathUtils.clamp(-1.2 * lead * (1 - kin.stageT), -1.2, 1.2);
        }
      } else if (kin.stage === 'hold') {
        applyTarget(pose, { ...STANCE, ...move.peak });
        if (combat.action === 'punch' && combat.comboStep >= COMBAT.comboSteps) {
          pose.bodyYaw = -Math.PI * 2;
          pose.neck[1] = 0;
        }
      } else if (kin.stage === 'recovery') {
        applyStance(pose);
      }
      combatPose = true;
    } else if (ctx.stanceActive) {
      applyStance(pose);
      pose.hipsOffset[1] -= Math.sin((ctx.clock / IDLE_CLOCK_RATE) * Math.PI * 4) * 0.012;
      combatPose = true;
    }
  }

  if (ctx.bulletTime) {
    if (combatPose) applyBulletDodgeLean(pose, ctx);
    else applyBulletDodge(pose, ctx);
  }
}
