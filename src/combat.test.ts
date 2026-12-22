import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createCombatState,
  evaluateIncomingHit,
  type MeleeTarget,
  strikeEnvelope,
  sweepMeleeHit,
  tickHitStop,
  updateCombat,
} from './combat';
import { COMBAT } from './config';
import type { CombatInput } from './input';

const NO_INPUT: CombatInput = {
  punch: false,
  kick: false,
  guard: false,
  stopBullets: false,
  debugBurst: false,
};

function stepCombat(
  state: ReturnType<typeof createCombatState>,
  seconds: number,
  input: CombatInput = NO_INPUT,
): void {
  const step = 1 / 120;
  let remaining = seconds;
  let first = true;
  const heldOnly: CombatInput = {
    ...input,
    punch: false,
    kick: false,
    debugBurst: false,
  };
  while (remaining > 1e-6) {
    const dt = Math.min(step, remaining);
    updateCombat(state, first ? input : heldOnly, dt);
    first = false;
    remaining -= dt;
  }
}

describe('strikeEnvelope', () => {
  it('returns negative windup, peak active near 1, decaying recovery, and 0 when none', () => {
    const none = createCombatState();
    expect(strikeEnvelope(none)).toBe(0);

    const windup = createCombatState();
    windup.phase = 'windup';
    windup.phaseDuration = 0.05;
    windup.phaseTime = 0.025;
    expect(strikeEnvelope(windup)).toBeLessThan(0);

    const active = createCombatState();
    active.phase = 'active';
    active.phaseDuration = 0.07;
    active.phaseTime = 0.07;
    expect(strikeEnvelope(active)).toBeCloseTo(1, 5);

    const recovery = createCombatState();
    recovery.phase = 'recovery';
    recovery.phaseDuration = 0.1;
    recovery.phaseTime = 0.05;
    expect(strikeEnvelope(recovery)).toBeCloseTo(0.25, 5);
  });
});

describe('combat combo and input buffer', () => {
  it('chains a 4-hit Wing Chun combo and resets to step 1 on the 5th strike or window expiry', () => {
    const state = createCombatState();

    for (const expectedStep of [1, 2, 3, 4] as const) {
      updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120);
      expect(state.action).toBe('punch');
      expect(state.comboStep).toBe(expectedStep);
      const totalSec =
        COMBAT.strikeWindupSec +
        COMBAT.strikeActiveSec +
        (expectedStep === 4 ? COMBAT.finisherRecoverySec : COMBAT.strikeRecoverySec);
      stepCombat(state, totalSec + 0.02);
      expect(state.action).toBe('idle');
    }

    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120);
    expect(state.comboStep).toBe(1);

    const strike1Sec =
      COMBAT.strikeWindupSec + COMBAT.strikeActiveSec + COMBAT.strikeRecoverySec;
    stepCombat(state, strike1Sec + COMBAT.comboWindowSec + 0.05);
    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120);
    expect(state.comboStep).toBe(1);
  });

  it('buffers a punch pressed during active frames and launches step 2 automatically', () => {
    const state = createCombatState();

    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120);
    expect(state.comboStep).toBe(1);

    stepCombat(state, COMBAT.strikeWindupSec + 0.01);
    expect(state.phase).toBe('active');

    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120);
    stepCombat(state, COMBAT.strikeActiveSec + COMBAT.strikeRecoverySec);

    expect(state.action).toBe('punch');
    expect(state.comboStep).toBe(2);
  });

  it('expires an early buffered punch during a 0.40 s kick, while chaining a press within the final 0.18 s window', () => {
    const kickTotalSec =
      COMBAT.kickWindupSec + COMBAT.kickActiveSec + COMBAT.kickRecoverySec;
    const staleState = createCombatState();

    updateCombat(staleState, { ...NO_INPUT, kick: true }, 1 / 120);
    expect(staleState.action).toBe('kick');

    stepCombat(staleState, 0.01);
    updateCombat(staleState, { ...NO_INPUT, punch: true }, 1 / 120);
    expect(staleState.bufferedAttack).toBe('punch');

    stepCombat(staleState, kickTotalSec - 0.01);
    expect(staleState.action).toBe('idle');
    expect(staleState.bufferedAttack).toBeNull();

    const freshState = createCombatState();
    updateCombat(freshState, { ...NO_INPUT, kick: true }, 1 / 120);
    stepCombat(freshState, kickTotalSec - COMBAT.bufferWindowSec + 0.04);
    expect(freshState.action).toBe('kick');

    updateCombat(freshState, { ...NO_INPUT, punch: true }, 1 / 120);
    stepCombat(freshState, COMBAT.bufferWindowSec - 0.02);

    expect(freshState.action).toBe('punch');
    expect(freshState.comboStep).toBe(1);
  });
});

describe('parry, hit-stop, counter window, and health regen', () => {
  const incomingBullet = () => ({
    kind: 'bullet' as const,
    damage: COMBAT.bulletDamage,
    origin: new Vector3(0, 1.5, -8),
    dir: new Vector3(0, 0, 1),
  });

  it('distinguishes 180 ms Perfect Parry, normal guard block, and unblocked chip damage', () => {
    const parriedState = createCombatState();
    updateCombat(parriedState, { ...NO_INPUT, guard: true }, 0.05);
    const parryRes = evaluateIncomingHit(
      parriedState,
      incomingBullet(),
      new Vector3(0, 0, -1),
    );
    expect(parryRes).toEqual({
      outcome: 'parried',
      damageTaken: 0,
      hitStopSec: COMBAT.hitStopSec,
    });
    expect(parriedState.health).toBe(1);
    expect(parriedState.hitStopTimer).toBeCloseTo(COMBAT.hitStopSec, 5);
    expect(parriedState.counterWindowTimer).toBeCloseTo(COMBAT.counterWindowSec, 5);

    const blockedState = createCombatState();
    stepCombat(blockedState, COMBAT.parryWindowSec + 0.03, { ...NO_INPUT, guard: true });
    updateCombat(blockedState, { ...NO_INPUT, guard: true }, 1 / 120);
    const blockRes = evaluateIncomingHit(
      blockedState,
      incomingBullet(),
      new Vector3(0, 0, -1),
    );
    expect(blockRes.outcome).toBe('blocked');
    expect(blockRes.damageTaken).toBeCloseTo(0.02, 5);
    expect(blockedState.health).toBeCloseTo(0.98, 5);

    const unblockedState = createCombatState();
    const hitRes = evaluateIncomingHit(
      unblockedState,
      incomingBullet(),
      new Vector3(0, 0, -1),
    );
    expect(hitRes.outcome).toBe('hit');
    expect(hitRes.damageTaken).toBeCloseTo(0.1, 5);
    expect(unblockedState.health).toBeCloseTo(0.9, 5);
  });

  it('ticks 60 ms hit-stop in real time while preserving a buffered counter-attack', () => {
    const state = createCombatState();
    updateCombat(state, { ...NO_INPUT, guard: true }, 0.01);
    evaluateIncomingHit(state, incomingBullet(), new Vector3(0, 0, -1));

    expect(tickHitStop(state, 0.025, { ...NO_INPUT, guard: true, punch: true })).toBe(
      true,
    );
    expect(state.bufferedAttack).toBe('punch');
    expect(tickHitStop(state, 0.02, { ...NO_INPUT, guard: true })).toBe(true);
    expect(tickHitStop(state, 0.02, { ...NO_INPUT, guard: true })).toBe(false);
    expect(state.hitStopTimer).toBe(0);

    updateCombat(state, { ...NO_INPUT, guard: true }, 1 / 120);
    expect(state.action).toBe('punch');
    expect(state.comboStep).toBe(1);
    expect(state.counterActive).toBe(true);
  });

  it('waits 3 s after damage before regenerating health back to 1.0', () => {
    const state = createCombatState();
    evaluateIncomingHit(state, incomingBullet());
    expect(state.health).toBeCloseTo(0.9, 5);

    stepCombat(state, 2.9);
    expect(state.health).toBeCloseTo(0.9, 5);

    stepCombat(state, 0.6);
    expect(state.health).toBe(1);
  });
});

describe('sweepMeleeHit', () => {
  it('hits targets inside forward cone and range, missing behind or out-of-range targets', () => {
    const targets: MeleeTarget[] = [
      { id: 'target', pos: new Vector3(0, 0, -8), radius: 0.45, height: 1.8 },
    ];

    const inRangeHit = sweepMeleeHit({
      playerPos: new Vector3(0, 0, -5.8),
      yaw: 0,
      pitch: 0,
      attack: 'punch',
      comboStep: 1,
      counter: true,
      targets,
    });
    expect(inRangeHit).not.toBeNull();
    expect(inRangeHit?.targetId).toBe('target');
    expect(inRangeHit?.counter).toBe(true);
    expect(inRangeHit?.damage).toBeCloseTo(
      COMBAT.punchDamage * COMBAT.counterDamageMultiplier,
      5,
    );

    const behindMiss = sweepMeleeHit({
      playerPos: new Vector3(0, 0, -5.8),
      yaw: Math.PI,
      pitch: 0,
      attack: 'punch',
      comboStep: 1,
      counter: false,
      targets,
    });
    expect(behindMiss).toBeNull();

    const farMiss = sweepMeleeHit({
      playerPos: new Vector3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      attack: 'kick',
      comboStep: 0,
      counter: false,
      targets,
    });
    expect(farMiss).toBeNull();
  });
});

describe('landed-hit snap-peak hit-stop and kick variants', () => {
  const nearTarget: MeleeTarget = {
    id: 'agent',
    pos: new Vector3(0, 0, -1.9),
    radius: 0.42,
    height: 1.8,
  };

  const hitCtx = {
    playerPos: new Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    targets: [nearTarget],
  };

  const whiffCtx = {
    playerPos: new Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    targets: [] as MeleeTarget[],
  };

  function enterActivePunch(
    state: ReturnType<typeof createCombatState>,
    ctx: typeof hitCtx,
  ): void {
    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120, ctx);
    expect(state.phase).toBe('windup');
    updateCombat(state, NO_INPUT, COMBAT.strikeWindupSec + 1e-4, ctx);
  }

  it('sets hit-stop at snap peak after a landed punch, not at registration', () => {
    const state = createCombatState();
    enterActivePunch(state, hitCtx);
    expect(state.phase).toBe('active');
    expect(state.hitRegistered).toBe(true);
    expect(state.pendingHitStop).toBe(true);
    expect(state.hitStopTimer).toBe(0);

    const peak = COMBAT.strikePeakFraction * COMBAT.strikeActiveSec;
    updateCombat(state, NO_INPUT, peak - state.phaseTime - 1e-4, hitCtx);
    expect(state.phase).toBe('active');
    expect(state.hitStopTimer).toBe(0);

    updateCombat(state, NO_INPUT, 2e-4, hitCtx);
    expect(state.hitStopTimer).toBeCloseTo(COMBAT.hitStopSec, 5);
    expect(state.pendingHitStop).toBe(false);
  });

  it('does not arm hit-stop on a whiff', () => {
    const state = createCombatState();
    enterActivePunch(state, whiffCtx);
    expect(state.hitRegistered).toBe(true);
    expect(state.pendingHitStop).toBe(false);
    updateCombat(state, NO_INPUT, COMBAT.strikeActiveSec, whiffCtx);
    expect(state.hitStopTimer).toBe(0);
  });

  it('still fires pending hit-stop when a single step overflows active', () => {
    const state = createCombatState();
    enterActivePunch(state, hitCtx);
    expect(state.pendingHitStop).toBe(true);
    updateCombat(state, NO_INPUT, 0.2, hitCtx);
    expect(state.hitStopTimer).toBeCloseTo(COMBAT.hitStopSec, 5);
    expect(state.pendingHitStop).toBe(false);
  });

  it('clears pending hit-stop when guard cancels a landed strike before the peak', () => {
    const state = createCombatState();
    enterActivePunch(state, hitCtx);
    expect(state.pendingHitStop).toBe(true);
    expect(state.hitStopTimer).toBe(0);

    updateCombat(state, { ...NO_INPUT, guard: true }, 1 / 120, hitCtx);
    expect(state.action).toBe('guard');
    expect(state.pendingHitStop).toBe(false);
    expect(state.hitStopTimer).toBe(0);

    updateCombat(state, { ...NO_INPUT, punch: true }, 1 / 120, whiffCtx);
    updateCombat(
      state,
      NO_INPUT,
      COMBAT.strikeWindupSec + COMBAT.strikeActiveSec,
      whiffCtx,
    );
    expect(state.hitStopTimer).toBe(0);
  });

  it('alternates push → roundhouse → push within the combo window, and resets after expiry', () => {
    const state = createCombatState();
    const kickTotal =
      COMBAT.kickWindupSec + COMBAT.kickActiveSec + COMBAT.kickRecoverySec;

    updateCombat(state, { ...NO_INPUT, kick: true }, 1 / 120);
    expect(state.kickVariant).toBe('push');
    stepCombat(state, kickTotal + 0.02);
    expect(state.lastKickVariant).toBe('push');
    expect(state.kickChainTimer).toBeGreaterThan(0);

    updateCombat(state, { ...NO_INPUT, kick: true }, 1 / 120);
    expect(state.kickVariant).toBe('roundhouse');
    stepCombat(state, kickTotal + 0.02);
    expect(state.lastKickVariant).toBe('roundhouse');

    updateCombat(state, { ...NO_INPUT, kick: true }, 1 / 120);
    expect(state.kickVariant).toBe('push');
    stepCombat(state, kickTotal + 0.02);

    stepCombat(state, COMBAT.comboWindowSec + 0.02);
    expect(state.lastKickVariant).toBeNull();
    expect(state.kickChainTimer).toBe(0);

    updateCombat(state, { ...NO_INPUT, kick: true }, 1 / 120);
    expect(state.kickVariant).toBe('push');
  });
});

describe('strike suspension', () => {
  const DT = 1 / 120;
  const suspended = { strikesSuspended: true };

  function hold(
    state: ReturnType<typeof createCombatState>,
    seconds: number,
    input: CombatInput = NO_INPUT,
  ): void {
    for (let n = 0; n < Math.round(seconds / DT); n += 1) {
      updateCombat(state, input, DT, suspended);
    }
  }

  it('holds a buffered punch until suspension ends', () => {
    const state = createCombatState();
    updateCombat(state, { ...NO_INPUT, punch: true }, DT, suspended);
    hold(state, 0.5);
    expect(state.phase).toBe('none');
    updateCombat(state, NO_INPUT, DT);
    expect(state.phase).toBe('windup');
  });

  it('lets a recovery finish and starts nothing', () => {
    const state = createCombatState();
    updateCombat(state, { ...NO_INPUT, punch: true }, DT);
    stepCombat(state, COMBAT.strikeWindupSec + COMBAT.strikeActiveSec + 0.02);
    expect(state.phase).toBe('recovery');
    updateCombat(state, { ...NO_INPUT, kick: true }, DT, suspended);
    hold(state, 0.4);
    expect(state.action).toBe('idle');
    expect(state.bufferedAttack).toBe('kick');
  });

  it('releases the guard and resumes it without a parry window', () => {
    const state = createCombatState();
    const guard = { ...NO_INPUT, guard: true };
    updateCombat(state, guard, DT);
    hold(state, 0.3, guard);
    expect(state.guarding).toBe(false);
    updateCombat(state, guard, DT);
    expect(state.guarding).toBe(true);
    expect(state.parryTimer).toBe(0);
  });

  it('keeps regenerating health', () => {
    const state = createCombatState();
    state.health = 0.5;
    state.timeSinceDamage = COMBAT.regenDelaySec;
    hold(state, 0.5);
    expect(state.health).toBeGreaterThan(0.5);
  });
});
