import { MathUtils, Vector3 } from 'three';
import { COMBAT, PLAYER, STUNT } from './config';
import type { CombatInput } from './input';

export type CombatAction = 'idle' | 'punch' | 'kick' | 'guard';
export type AttackPhase = 'none' | 'windup' | 'active' | 'recovery';
export type BufferedAttack = 'punch' | 'kick' | null;
export type ParryOutcome = 'parried' | 'blocked' | 'hit';
export type AttackKind = 'punch' | 'finisher' | 'kick';

export interface MeleeTarget {
  id: string;
  pos: Vector3;
  radius: number;
  height: number;
}

export interface HitEvent {
  targetId: string;
  attack: AttackKind;
  comboStep: number;
  damage: number;
  knockback: Vector3;
  hitPos: Vector3;
  counter: boolean;
}

export interface IncomingHit {
  kind: 'bullet' | 'melee';
  damage: number;
  origin: Vector3;
  dir: Vector3;
}

export interface ParryResult {
  outcome: ParryOutcome;
  damageTaken: number;
  hitStopSec: number;
}

export interface CombatStepContext {
  playerPos?: Vector3;
  yaw?: number;
  pitch?: number;
  targets?: MeleeTarget[];
  onSwing?: (kind: 'punch' | 'kick', comboStep: number) => void;
  onHit?: (hit: HitEvent) => void;
  strikesSuspended?: boolean;
}

export interface CombatState {
  action: CombatAction;
  phase: AttackPhase;
  phaseTime: number;
  phaseDuration: number;
  comboStep: number;
  lastComboStep: number;
  comboWindowTimer: number;
  bufferedAttack: BufferedAttack;
  bufferTimer: number;
  hitRegistered: boolean;
  counterActive: boolean;
  guarding: boolean;
  guardLatch: boolean;
  parryTimer: number;
  guardCooldownTimer: number;
  parryFlashTimer: number;
  counterWindowTimer: number;
  hitStopTimer: number;
  kickVariant: 'push' | 'roundhouse';
  lastKickVariant: 'push' | 'roundhouse' | null;
  kickChainTimer: number;
  pendingHitStop: boolean;
  health: number;
  timeSinceDamage: number;
}

export function strikeEnvelope(state: CombatState): number {
  const denom = Math.max(0.001, state.phaseDuration);
  const t = MathUtils.clamp(state.phaseTime / denom, 0, 1);
  if (state.phase === 'windup') {
    return -0.22 * Math.sin(t * Math.PI * 0.5);
  }
  if (state.phase === 'active') {
    return MathUtils.lerp(-0.22, 1, Math.min(1, t * 1.35));
  }
  if (state.phase === 'recovery') {
    return (1 - t) * (1 - t);
  }
  return 0;
}

export function createCombatState(): CombatState {
  return {
    action: 'idle',
    phase: 'none',
    phaseTime: 0,
    phaseDuration: 0,
    comboStep: 0,
    lastComboStep: 0,
    comboWindowTimer: 0,
    bufferedAttack: null,
    bufferTimer: 0,
    hitRegistered: false,
    counterActive: false,
    guarding: false,
    guardLatch: false,
    parryTimer: 0,
    guardCooldownTimer: 0,
    parryFlashTimer: 0,
    counterWindowTimer: 0,
    hitStopTimer: 0,
    kickVariant: 'push',
    lastKickVariant: null,
    kickChainTimer: 0,
    pendingHitStop: false,
    health: 1,
    timeSinceDamage: COMBAT.regenDelaySec,
  };
}

export interface SweepOptions {
  playerPos: Vector3;
  yaw: number;
  pitch: number;
  attack: 'punch' | 'kick';
  comboStep: number;
  counter: boolean;
  targets: MeleeTarget[];
}

export function sweepMeleeHit(opts: SweepOptions): HitEvent | null {
  const strikeY = opts.playerPos.y + PLAYER.eyeHeight * 0.78;
  const originX = opts.playerPos.x;
  const originZ = opts.playerPos.z;
  const range = opts.attack === 'kick' ? COMBAT.kickRange : COMBAT.meleeRange;

  const cosPitch = Math.cos(opts.pitch);
  const forwardX = -Math.sin(opts.yaw) * cosPitch;
  const forwardY = Math.sin(opts.pitch);
  const forwardZ = -Math.cos(opts.yaw) * cosPitch;

  let bestTarget: MeleeTarget | null = null;
  let bestDist = range + 1;
  let bestHitY = strikeY;

  for (const target of opts.targets) {
    const clampedY = MathUtils.clamp(strikeY, target.pos.y, target.pos.y + target.height);
    const dx = target.pos.x - originX;
    const dy = clampedY - strikeY;
    const dz = target.pos.z - originZ;
    const centerDist = Math.hypot(dx, dy, dz);
    const surfaceDist = Math.max(0, centerDist - target.radius);

    if (surfaceDist > range || surfaceDist >= bestDist) {
      continue;
    }

    if (surfaceDist > 0 && centerDist > 1e-5) {
      const dot = (dx * forwardX + dy * forwardY + dz * forwardZ) / centerDist;
      if (dot < COMBAT.meleeCosHalfAngle) {
        continue;
      }
    }

    bestDist = surfaceDist;
    bestTarget = target;
    bestHitY = clampedY;
  }

  if (!bestTarget) {
    return null;
  }

  const isFinisher = opts.attack === 'punch' && opts.comboStep >= COMBAT.comboSteps;
  const attackKind: AttackKind =
    opts.attack === 'kick' ? 'kick' : isFinisher ? 'finisher' : 'punch';
  const baseDamage =
    attackKind === 'kick'
      ? COMBAT.kickDamage
      : attackKind === 'finisher'
        ? COMBAT.finisherDamage
        : COMBAT.punchDamage;
  const damage = opts.counter ? baseDamage * COMBAT.counterDamageMultiplier : baseDamage;
  const knockMag =
    attackKind === 'kick'
      ? COMBAT.kickKnockback
      : attackKind === 'finisher'
        ? COMBAT.finisherKnockback
        : COMBAT.punchKnockback;
  const planarX = -Math.sin(opts.yaw);
  const planarZ = -Math.cos(opts.yaw);

  return {
    targetId: bestTarget.id,
    attack: attackKind,
    comboStep: opts.comboStep,
    damage,
    knockback: new Vector3(planarX * knockMag, 0, planarZ * knockMag),
    hitPos: new Vector3(
      bestTarget.pos.x - planarX * bestTarget.radius * 0.6,
      bestHitY,
      bestTarget.pos.z - planarZ * bestTarget.radius * 0.6,
    ),
    counter: opts.counter,
  };
}

export function sweepRadialHits(o: {
  playerPos: Vector3;
  yaw: number;
  targets: readonly MeleeTarget[];
}): HitEvent[] {
  const hits: HitEvent[] = [];
  for (const target of o.targets) {
    const dx = target.pos.x - o.playerPos.x;
    const dz = target.pos.z - o.playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (
      dist - target.radius > STUNT.sweepRadius ||
      Math.abs(target.pos.y - o.playerPos.y) > STUNT.sweepFootReach
    ) {
      continue;
    }
    const outX = dist > 1e-5 ? dx / dist : -Math.sin(o.yaw);
    const outZ = dist > 1e-5 ? dz / dist : -Math.cos(o.yaw);
    hits.push({
      targetId: target.id,
      attack: 'kick',
      comboStep: 0,
      damage: COMBAT.kickDamage,
      knockback: new Vector3(outX, 0, outZ).multiplyScalar(COMBAT.punchKnockback),
      hitPos: target.pos.clone().setY(target.pos.y + STUNT.sweepHitLift),
      counter: false,
    });
  }
  return hits;
}

function phaseDurationFor(
  action: 'punch' | 'kick',
  phase: 'windup' | 'active' | 'recovery',
  comboStep: number,
): number {
  if (action === 'kick') {
    if (phase === 'windup') return COMBAT.kickWindupSec;
    if (phase === 'active') return COMBAT.kickActiveSec;
    return COMBAT.kickRecoverySec;
  }
  if (phase === 'windup') return COMBAT.strikeWindupSec;
  if (phase === 'active') return COMBAT.strikeActiveSec;
  return comboStep >= COMBAT.comboSteps
    ? COMBAT.finisherRecoverySec
    : COMBAT.strikeRecoverySec;
}

function enterGuard(s: CombatState, freshPress: boolean): void {
  s.action = 'guard';
  s.phase = 'none';
  s.phaseTime = 0;
  s.phaseDuration = 0;
  s.guarding = true;
  s.pendingHitStop = false;
  if (freshPress && s.guardCooldownTimer <= 0) {
    s.parryTimer = COMBAT.parryWindowSec;
    s.guardCooldownTimer = COMBAT.guardCooldownSec;
  } else if (!freshPress) {
    s.parryTimer = 0;
  }
}

function startAttack(
  s: CombatState,
  kind: 'punch' | 'kick',
  context?: CombatStepContext,
): void {
  s.guarding = false;
  s.parryTimer = 0;
  s.bufferedAttack = null;
  s.bufferTimer = 0;
  s.hitRegistered = false;
  s.pendingHitStop = false;
  s.counterActive = s.counterWindowTimer > 0;
  s.counterWindowTimer = 0;
  s.action = kind;

  if (kind === 'punch') {
    const canChain =
      s.comboWindowTimer > 0 &&
      s.lastComboStep > 0 &&
      s.lastComboStep < COMBAT.comboSteps;
    s.comboStep = canChain ? s.lastComboStep + 1 : 1;
  } else {
    s.comboStep = 0;
    s.lastComboStep = 0;
    s.kickVariant =
      s.kickChainTimer > 0 && s.lastKickVariant === 'push' ? 'roundhouse' : 'push';
  }

  s.comboWindowTimer = 0;
  s.phase = 'windup';
  s.phaseTime = 0;
  s.phaseDuration = phaseDurationFor(kind, 'windup', s.comboStep);
  context?.onSwing?.(kind, s.comboStep);
}

export function bufferCombatInput(s: CombatState, input: CombatInput): void {
  if (input.kick) {
    s.bufferedAttack = 'kick';
    s.bufferTimer = COMBAT.bufferWindowSec;
  } else if (input.punch) {
    s.bufferedAttack = 'punch';
    s.bufferTimer = COMBAT.bufferWindowSec;
  }
}

export function tickHitStop(
  s: CombatState,
  realDt: number,
  input?: CombatInput,
): boolean {
  if (input) {
    bufferCombatInput(s, input);
  }
  if (s.hitStopTimer <= 0) {
    return false;
  }
  s.hitStopTimer = Math.max(0, s.hitStopTimer - Math.max(0, realDt));
  return s.hitStopTimer > 0;
}

export function evaluateIncomingHit(
  s: CombatState,
  hit: IncomingHit,
  playerForward?: Vector3,
): ParryResult {
  const isFrontal = !playerForward || playerForward.dot(hit.dir) <= 0.2;

  if (s.guarding && isFrontal) {
    if (s.parryTimer > 0) {
      s.hitStopTimer = COMBAT.hitStopSec;
      s.counterWindowTimer = COMBAT.counterWindowSec;
      s.parryFlashTimer = 0.28;
      return {
        outcome: 'parried',
        damageTaken: 0,
        hitStopSec: COMBAT.hitStopSec,
      };
    }

    const damageTaken = hit.damage * COMBAT.guardedDamageFactor;
    s.health = Math.max(0, s.health - damageTaken);
    s.timeSinceDamage = 0;
    return {
      outcome: 'blocked',
      damageTaken,
      hitStopSec: 0,
    };
  }

  s.health = Math.max(0, s.health - hit.damage);
  s.timeSinceDamage = 0;
  return {
    outcome: 'hit',
    damageTaken: hit.damage,
    hitStopSec: 0,
  };
}

function tryRegisterMeleeHit(s: CombatState, context?: CombatStepContext): void {
  if (
    s.hitRegistered ||
    s.phase !== 'active' ||
    (s.action !== 'punch' && s.action !== 'kick') ||
    !context?.playerPos ||
    !context.targets
  ) {
    return;
  }
  s.hitRegistered = true;
  const hit = sweepMeleeHit({
    playerPos: context.playerPos,
    yaw: context.yaw ?? 0,
    pitch: context.pitch ?? 0,
    attack: s.action,
    comboStep: s.comboStep,
    counter: s.counterActive,
    targets: context.targets,
  });
  if (hit) {
    s.pendingHitStop = true;
    context.onHit?.(hit);
  }
}

export function updateCombat(
  s: CombatState,
  input: CombatInput,
  dt: number,
  context?: CombatStepContext,
): void {
  const suspended = context?.strikesSuspended ?? false;
  if (s.bufferTimer > 0 && !suspended) {
    s.bufferTimer = Math.max(0, s.bufferTimer - dt);
    if (s.bufferTimer === 0) {
      s.bufferedAttack = null;
    }
  }
  bufferCombatInput(s, input);
  if (suspended && s.bufferedAttack) {
    s.bufferTimer = COMBAT.bufferWindowSec;
  }

  if (s.guardCooldownTimer > 0 && !input.guard) {
    s.guardCooldownTimer = Math.max(0, s.guardCooldownTimer - dt);
  }
  if (s.parryFlashTimer > 0) {
    s.parryFlashTimer = Math.max(0, s.parryFlashTimer - dt);
  }
  if (s.counterWindowTimer > 0) {
    s.counterWindowTimer = Math.max(0, s.counterWindowTimer - dt);
  }
  if (s.comboWindowTimer > 0) {
    s.comboWindowTimer = Math.max(0, s.comboWindowTimer - dt);
    if (s.comboWindowTimer === 0) {
      s.lastComboStep = 0;
    }
  }
  if (s.kickChainTimer > 0) {
    s.kickChainTimer = Math.max(0, s.kickChainTimer - dt);
    if (s.kickChainTimer === 0) {
      s.lastKickVariant = null;
    }
  }

  s.timeSinceDamage += dt;
  if (s.health < 1 && s.timeSinceDamage >= COMBAT.regenDelaySec) {
    s.health = Math.min(1, s.health + COMBAT.regenPerSec * dt);
  }

  const freshGuardPress = input.guard && !s.guardLatch;
  s.guardLatch = input.guard;

  if (suspended && s.action === 'guard') {
    s.guarding = false;
    s.parryTimer = 0;
    s.action = 'idle';
  }

  if (!suspended && freshGuardPress && !s.bufferedAttack) {
    enterGuard(s, true);
    s.parryTimer = Math.max(0, s.parryTimer - dt);
    return;
  }

  if (s.action === 'guard') {
    if (s.bufferedAttack) {
      startAttack(s, s.bufferedAttack, context);
      return;
    }
    if (!input.guard) {
      s.guarding = false;
      s.parryTimer = 0;
      s.action = 'idle';
    } else {
      s.parryTimer = Math.max(0, s.parryTimer - dt);
      return;
    }
  }

  if (!suspended && s.action === 'idle') {
    if (s.bufferedAttack) {
      startAttack(s, s.bufferedAttack, context);
      return;
    }
    if (input.guard) {
      enterGuard(s, false);
      return;
    }
  }

  if (s.action === 'punch' || s.action === 'kick') {
    s.phaseTime += dt;
    while (s.phaseTime >= s.phaseDuration && s.phase !== 'none') {
      const overflow = s.phaseTime - s.phaseDuration;
      if (s.phase === 'windup') {
        s.phase = 'active';
        s.phaseTime = overflow;
        s.phaseDuration = phaseDurationFor(s.action, 'active', s.comboStep);
        tryRegisterMeleeHit(s, context);
      } else if (s.phase === 'active') {
        if (s.pendingHitStop) {
          s.hitStopTimer = COMBAT.hitStopSec;
          s.pendingHitStop = false;
        }
        s.phase = 'recovery';
        s.phaseTime = overflow;
        s.phaseDuration = phaseDurationFor(s.action, 'recovery', s.comboStep);
      } else {
        if (s.action === 'punch' && s.comboStep < COMBAT.comboSteps) {
          s.lastComboStep = s.comboStep;
          s.comboWindowTimer = COMBAT.comboWindowSec;
        } else {
          s.lastComboStep = 0;
          s.comboWindowTimer = 0;
        }
        if (s.action === 'kick') {
          s.lastKickVariant = s.kickVariant;
          s.kickChainTimer = COMBAT.comboWindowSec;
        }
        s.counterActive = false;
        s.action = 'idle';
        s.phase = 'none';
        s.phaseTime = 0;
        s.phaseDuration = 0;
        if (!suspended && s.bufferedAttack) {
          startAttack(s, s.bufferedAttack, context);
        } else if (!suspended && input.guard) {
          enterGuard(s, false);
        }
        break;
      }
    }
    tryRegisterMeleeHit(s, context);
    if (
      s.pendingHitStop &&
      s.phase === 'active' &&
      s.phaseTime >= COMBAT.strikePeakFraction * s.phaseDuration
    ) {
      s.hitStopTimer = COMBAT.hitStopSec;
      s.pendingHitStop = false;
    }
  }
}
