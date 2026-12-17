import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyHitToDummy,
  createCombatState,
  createDummyState,
  dummyAsTarget,
  evaluateIncomingHit,
  type HitEvent,
  strikeEnvelope,
  sweepMeleeHit,
  tickHitStop,
  triggerDummyBurst,
  updateCombat,
  updateDummy,
} from './combat';
import { COMBAT, PROJECTILE } from './config';
import type { CombatInput } from './input';

const NO_INPUT: CombatInput = {
  punch: false,
  kick: false,
  guard: false,
  stopBullets: false,
  fireDummy: false,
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
    fireDummy: false,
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

describe('sweepMeleeHit and street dummy', () => {
  it('hits targets inside forward cone and range, missing behind or out-of-range targets', () => {
    const dummy = createDummyState();
    const targets = [dummyAsTarget(dummy)];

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
    expect(inRangeHit?.targetId).toBe('dummy');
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

  it('applies stronger kick knockback to the dummy at (0, 0, -8), springs back, and fires a 3-round burst', () => {
    const state = createCombatState();
    const punchDummy = createDummyState();
    const kickDummy = createDummyState();
    expect(punchDummy.pos).toEqual(new Vector3(0, 0, -8));

    const hits: HitEvent[] = [];
    const runStrike = (
      kind: 'punch' | 'kick',
      dummy: ReturnType<typeof createDummyState>,
    ) => {
      const total = 0.25;
      let t = 0;
      let first = true;
      while (t < total) {
        updateCombat(state, first ? { ...NO_INPUT, [kind]: true } : NO_INPUT, 1 / 120, {
          playerPos: new Vector3(0, 0, -5.8),
          yaw: 0,
          pitch: 0,
          targets: [dummyAsTarget(dummy)],
          onHit: (hit) => {
            hits.push(hit);
            applyHitToDummy(dummy, hit);
          },
        });
        updateDummy(dummy, 1 / 120);
        first = false;
        t += 1 / 120;
      }
    };

    runStrike('punch', punchDummy);
    stepCombat(state, 0.3);
    runStrike('kick', kickDummy);

    expect(hits).toHaveLength(2);
    expect(kickDummy.pos.z).toBeLessThan(punchDummy.pos.z);
    expect(kickDummy.pos.z).toBeLessThan(-8.4);

    for (let i = 0; i < 480; i += 1) {
      updateDummy(kickDummy, 1 / 120);
    }
    expect(kickDummy.pos.distanceTo(new Vector3(0, 0, -8))).toBeLessThan(0.05);

    const shots: Vector3[] = [];
    triggerDummyBurst(kickDummy);
    for (let i = 0; i < 60; i += 1) {
      updateDummy(kickDummy, 0.01, (muzzlePos) => shots.push(muzzlePos));
    }
    expect(shots).toHaveLength(PROJECTILE.burstCount);
  });
});
