import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './agents/agent-types';
import { claimNearestCivilian } from './characters/civilians';
import { buildWorld } from './collision';
import { type IncomingHit, type ParryResult, tickHitStop } from './combat';
import { AGENT, CITY, COMBAT, DEATH } from './config';
import type { CombatInput } from './input';
import type { GameEvent } from './player';
import { frozenProjectileCount, spawnProjectile } from './projectiles';
import {
  createSimulation,
  dyingProgress,
  resetSimulation,
  type Simulation,
  type SimulationSinks,
  type StepInput,
  stepSimulation,
  toggleGunsEnabled,
} from './simulation';
import { stuntProgress } from './stunts';
import { toggle } from './timescale';

const DT = 1 / 60;

interface Recorder extends SimulationSinks {
  agentEvents: AgentEvent[];
  gameEvents: GameEvent[];
  resolved: { incoming: IncomingHit; result: ParryResult }[];
  dropped: number[];
  deaths: number;
}

function recorder(): Recorder {
  const r: Recorder = {
    agentEvents: [],
    gameEvents: [],
    resolved: [],
    dropped: [],
    deaths: 0,
    onGameEvent: (e) => r.gameEvents.push(e),
    onAgentEvent: (e) => r.agentEvents.push(e),
    onSwing: () => undefined,
    onPlayerHitLanded: () => undefined,
    onIncomingResolved: (incoming, result) => r.resolved.push({ incoming, result }),
    onRipple: () => undefined,
    onWorldImpact: () => undefined,
    onWhiz: () => undefined,
    onDropFrozen: (count) => r.dropped.push(count),
    onDeath: () => {
      r.deaths += 1;
    },
  };
  return r;
}

function input(combat: Partial<CombatInput> = {}): StepInput {
  return {
    intent: {
      move: { x: 0, z: 0 },
      yawDelta: 0,
      pitchDelta: 0,
      sprint: false,
      jump: false,
      doubleTap: false,
      ascend: false,
      descend: false,
    },
    combat: {
      punch: false,
      kick: false,
      guard: false,
      stopBullets: false,
      debugBurst: false,
      ...combat,
    },
  };
}

function flatSim(agentCount = 1): Simulation {
  return createSimulation(buildWorld([], 40), CITY.seed, { agentCount });
}

function agentOf(sim: Simulation) {
  const a = sim.agents.agents[0];
  if (!a) throw new Error('no agent');
  return a;
}

function placeAgent(sim: Simulation, x: number, z: number): void {
  const a = agentOf(sim);
  a.pos.set(x, 0, z);
  a.state = 'pursue';
  a.yaw = Math.atan2(-(sim.player.pos.x - x), -(sim.player.pos.z - z));
}

function stepUntil(
  sim: Simulation,
  sinks: SimulationSinks,
  done: () => boolean,
  stepInput: () => StepInput = () => input(),
  maxSteps = 600,
): void {
  for (let i = 0; i < maxSteps && !done(); i += 1) {
    stepSimulation(sim, DT, stepInput(), sinks);
  }
  expect(done()).toBe(true);
}

function stepFor(
  sim: Simulation,
  sinks: SimulationSinks,
  sec: number,
  i = input(),
): void {
  for (let n = 0; n < Math.round(sec / DT); n += 1) {
    stepSimulation(sim, DT, i, sinks);
  }
}

function killNeoWithBullet(sim: Simulation, sinks: Recorder): void {
  sim.combat.health = 0.05;
  toggle(sim.timeScale);
  placeAgent(sim, 0, -20);
  agentOf(sim).fireCooldown = 99;
  stepSimulation(sim, DT, input({ debugBurst: true }), sinks);
  stepUntil(sim, sinks, () => sim.life !== 'alive');
}

describe('simulation', () => {
  it('parries a melee strike only when guard is pressed inside the window', () => {
    const sim = flatSim();
    const sinks = recorder();
    placeAgent(sim, 0, -2);
    const hasTelegraph = () => sinks.agentEvents.some((e) => e.type === 'telegraph');

    stepUntil(sim, sinks, hasTelegraph);
    stepFor(sim, sinks, 0.12);
    stepUntil(
      sim,
      sinks,
      () => sinks.resolved.length > 0,
      () => input({ guard: true }),
    );

    expect(sinks.resolved[0]?.result.outcome).toBe('parried');
    expect(agentOf(sim).state).toBe('staggered');
    expect(sim.combat.hitStopTimer).toBe(COMBAT.hitStopSec);
    expect(sim.combat.health).toBe(1);

    const control = flatSim();
    const controlSinks = recorder();
    placeAgent(control, 0, -2);
    stepUntil(control, controlSinks, () =>
      controlSinks.agentEvents.some((e) => e.type === 'telegraph'),
    );
    stepUntil(
      control,
      controlSinks,
      () => controlSinks.resolved.length > 0,
      () => input({ guard: true }),
    );
    expect(controlSinks.resolved[0]?.result.outcome).toBe('blocked');
  });

  it('freezes then drops Agent bullets under bullet time without hitting Neo', () => {
    const sim = flatSim();
    const sinks = recorder();
    placeAgent(sim, 0, -30);
    agentOf(sim).fireCooldown = 99;
    toggle(sim.timeScale);
    expect(sim.timeScale.active).toBe(true);

    stepSimulation(sim, DT, input({ debugBurst: true, stopBullets: true }), sinks);
    stepUntil(
      sim,
      sinks,
      () => frozenProjectileCount(sim.projectiles) === 3,
      () => input({ stopBullets: true }),
    );
    const bullets = sim.projectiles.slots.filter((s) => s.state === 'frozen');
    expect(bullets).toHaveLength(3);

    stepSimulation(sim, DT, input(), sinks);
    expect(bullets.every((s) => s.state === 'falling')).toBe(true);
    expect(sinks.dropped).toEqual([3]);

    stepUntil(sim, sinks, () => bullets.every((s) => s.state === 'dead'));
    expect(bullets.every((s) => s.pos.y <= 0.05)).toBe(true);
    expect(sinks.resolved).toHaveLength(0);
  });

  it('moves alive → dying → dead exactly once and freezes the player afterwards', () => {
    const sim = flatSim();
    const sinks = recorder();
    killNeoWithBullet(sim, sinks);

    expect(sim.life).toBe('dying');
    expect(sim.timeScale.active).toBe(false);
    expect(dyingProgress(sim)).toBeGreaterThanOrEqual(0);
    expect(dyingProgress(sim)).toBeLessThan(1);
    expect(sinks.deaths).toBe(0);

    stepFor(sim, sinks, DEATH.dyingSec + 2 * DT);
    expect(sim.life).toBe('dead');
    expect(dyingProgress(sim)).toBe(1);
    expect(sinks.deaths).toBe(1);

    const frozenPos = sim.player.pos.clone();
    stepFor(sim, sinks, 0.5);
    expect(sim.player.pos.equals(frozenPos)).toBe(true);
    expect(sinks.deaths).toBe(1);
  });

  it('resets every part of the simulation (1-agent and default 4-agent)', () => {
    const sim = flatSim();
    const sinks = recorder();
    killNeoWithBullet(sim, sinks);
    stepFor(sim, sinks, DEATH.dyingSec + 2 * DT);
    expect(sim.life).toBe('dead');

    const claimed = claimNearestCivilian(sim.civilians, sim.player.pos, 1e6);
    expect(claimed).not.toBeNull();
    agentOf(sim).claimedCivilianId = claimed?.id ?? null;
    agentOf(sim).health = 0.2;
    agentOf(sim).state = 'staggered';
    sim.agents.defeatedCount = 3;
    sim.timeScale.focus = 0.3;
    sim.player.pos.set(5, 2, 5);
    sim.player.yaw = 1;

    resetSimulation(sim);

    expect(sim.combat.health).toBe(1);
    expect(sim.player.pos.toArray()).toEqual([0, 0, 0]);
    expect(sim.player.yaw).toBe(0);
    expect(sim.previous.pos.toArray()).toEqual([0, 0, 0]);
    expect(sim.projectiles.slots.every((s) => s.state === 'dead')).toBe(true);
    expect(sim.life).toBe('alive');
    expect(sim.timeScale.focus).toBe(1);
    expect(sim.timeScale.active).toBe(false);
    expect(sim.agents.agents).toHaveLength(1);
    expect(sim.agents.agents.every((a) => a.state === 'pursue' && a.health === 1)).toBe(
      true,
    );
    expect(sim.civilians.agents.filter((c) => c.state === 'claimed')).toHaveLength(0);
    expect(sim.agents.defeatedCount).toBe(0);

    const full = createSimulation(buildWorld([], 40), CITY.seed);
    expect(full.agents.agents).toHaveLength(AGENT.count);
    resetSimulation(full);
    expect(full.agents.agents).toHaveLength(AGENT.count);
    expect(full.agents.agents.every((a) => a.state === 'pursue' && a.health === 1)).toBe(
      true,
    );
  });

  it('pushes Neo back 0.6 m along the strike direction on a blocked melee hit', () => {
    const sim = flatSim();
    const sinks = recorder();
    placeAgent(sim, 0, -2);
    stepUntil(sim, sinks, () => sinks.agentEvents.some((e) => e.type === 'telegraph'));
    stepUntil(
      sim,
      sinks,
      () => sinks.resolved.length > 0,
      () => input({ guard: true }),
    );

    expect(sinks.resolved[0]?.result.outcome).toBe('blocked');
    const dir = sinks.resolved[0]?.incoming.dir;
    expect(dir).toBeDefined();
    const dispX = sim.player.pos.x;
    const dispZ = sim.player.pos.z;
    expect(Math.hypot(dispX, dispZ)).toBeCloseTo(AGENT.guardPushbackDist, 5);
    expect(dispX * (dir?.x ?? 0) + dispZ * (dir?.z ?? 0)).toBeCloseTo(
      AGENT.guardPushbackDist,
      5,
    );

    stepFor(sim, sinks, 3 * DT, input({ guard: true }));
    expect(sim.player.pos.x).toBeCloseTo(dispX, 5);
    expect(sim.player.pos.z).toBeCloseTo(dispZ, 5);
  });

  it('knocks an Agent back when a dive-bomb impact lands on it', () => {
    const sim = flatSim();
    const sinks = recorder();
    placeAgent(sim, 6, 0);
    sim.player.pos.set(6, 0.5, 0);
    sim.player.mode = 'flying';
    sim.player.vel.set(0, -100, 0);

    stepSimulation(sim, DT, input(), sinks);

    expect(sinks.gameEvents.some((e) => e.type === 'impact')).toBe(true);
    expect(agentOf(sim).state).toBe('knockback');
    expect(Number.isFinite(agentOf(sim).pos.x)).toBe(true);
    expect(new Vector3().copy(agentOf(sim).vel).lengthSq()).toBeGreaterThan(0);
  });

  it('toggleGunsEnabled hard-cuts Agent guns and survives resetSimulation', () => {
    const sim = flatSim();
    const sinks = recorder();
    expect(sim.gunsEnabled).toBe(true);

    placeAgent(sim, 0, -25);
    const agent = agentOf(sim);
    agent.fireCooldown = 0;
    stepUntil(sim, sinks, () => agent.state === 'ranged_fire');
    expect(agent.aiming).toBe(true);

    expect(toggleGunsEnabled(sim)).toBe(false);
    expect(sim.gunsEnabled).toBe(false);
    expect(agent.state).toBe('pursue');
    expect(agent.aiming).toBe(false);
    expect(agent.burstRemaining).toBe(0);

    const fireBefore = sinks.agentEvents.filter((e) => e.type === 'fire').length;
    stepFor(sim, sinks, 1);
    expect(sinks.agentEvents.filter((e) => e.type === 'fire').length).toBe(fireBefore);
    expect(agent.state).not.toBe('ranged_fire');

    resetSimulation(sim);
    expect(sim.gunsEnabled).toBe(false);

    expect(toggleGunsEnabled(sim)).toBe(true);
    expect(sim.gunsEnabled).toBe(true);
  });
});

describe('stunts and lunge in the simulation', () => {
  function advance(sim: Simulation, sinks: SimulationSinks, stepInput = input()): void {
    if (sim.combat.hitStopTimer > 0) {
      tickHitStop(sim.combat, DT);
    } else {
      stepSimulation(sim, DT, stepInput, sinks);
    }
  }

  function advanceUntil(
    sim: Simulation,
    sinks: SimulationSinks,
    done: () => boolean,
    stepInput = input(),
  ): void {
    for (let n = 0; n < 600 && !done(); n += 1) advance(sim, sinks, stepInput);
    expect(done()).toBe(true);
  }

  function pressing(
    intent: Partial<StepInput['intent']>,
    combat: Partial<CombatInput> = {},
  ): StepInput {
    const base = input(combat);
    return { combat: base.combat, intent: { ...base.intent, ...intent } };
  }

  function placeDummy(sim: Simulation, index: number, z: number): void {
    const a = sim.agents.agents[index];
    if (!a) throw new Error('no agent');
    a.pos.set(0, 0, z);
    a.state = 'staggered';
    a.stateTimer = 99;
    a.dodgeCooldown = 99;
  }

  function counting(): { sinks: Recorder; hits: string[] } {
    const sinks = recorder();
    const hits: string[] = [];
    sinks.onPlayerHitLanded = (hit) => hits.push(hit.targetId);
    return { sinks, hits };
  }

  const roll = { move: { x: 1, z: 0 }, stunt: true };

  it('holds a punch pressed mid-roll until the roll ends', () => {
    const sim = flatSim(0);
    const sinks = recorder();
    advance(sim, sinks, pressing(roll));
    advance(sim, sinks, input({ punch: true }));
    while (sim.player.stunt.kind !== null) {
      expect(sim.combat.phase).toBe('none');
      advance(sim, sinks);
    }
    advance(sim, sinks);
    expect(sim.combat.phase).toBe('windup');
  });

  it('starts no stunt during a windup', () => {
    const sim = flatSim(0);
    const sinks = recorder();
    advance(sim, sinks, input({ punch: true }));
    advance(sim, sinks, pressing({ stunt: true }));
    expect(sim.player.stunt.kind).toBeNull();
  });

  it('discards an armed landing roll during a windup', () => {
    const sim = flatSim(0);
    const sinks = recorder();
    advance(sim, sinks, pressing({ jump: true }));
    advanceUntil(sim, sinks, () => sim.player.vel.y <= -8);
    advance(sim, sinks, pressing({ stunt: true }));
    expect(sim.player.stunt.landingArmed).toBe(true);
    advanceUntil(sim, sinks, () => sim.player.pos.y < 0.9);
    expect(sim.player.mode).toBe('air');
    advance(sim, sinks, input({ punch: true }));
    advanceUntil(sim, sinks, () => sim.player.mode === 'ground');
    expect(sim.player.stunt.kind).toBeNull();
  });

  it.each([
    [1.5, 2],
    [3, 0],
  ])('sweeps every Agent in range once (%f m)', (distance, expected) => {
    const sim = flatSim(2);
    const { sinks, hits } = counting();
    placeDummy(sim, 0, -distance);
    placeDummy(sim, 1, distance);
    advance(sim, sinks, pressing({ stunt: true }));
    expect(sim.player.stunt.kind).toBe('sweep');
    advanceUntil(sim, sinks, () => sim.player.stunt.kind === null);
    expect(hits).toHaveLength(expected);
    expect(new Set(hits).size).toBe(expected);
  });

  it('passes a chest-high bullet over a slide and not over a standing hero', () => {
    const shoot = (sim: Simulation, sinks: Recorder) => {
      const from = new Vector3(0, 1.3, sim.player.pos.z - 3);
      spawnProjectile(sim.projectiles, from, new Vector3(0, 0, 1));
      stepFor(sim, sinks, 0.15);
      return sinks.resolved.length;
    };
    expect(shoot(flatSim(0), recorder())).toBe(1);

    const sim = flatSim(0);
    const sinks = recorder();
    const sprint = { move: { x: 0, z: 1 }, sprint: true };
    advance(sim, sinks, pressing({ ...sprint, stunt: true }));
    advanceUntil(sim, sinks, () => stuntProgress(sim.player.stunt) >= 0.3);
    expect(shoot(sim, sinks)).toBe(0);
  });

  it('reset clears the stunt and the held strike', () => {
    const sim = flatSim(0);
    const sinks = recorder();
    advance(sim, sinks, pressing(roll));
    advance(sim, sinks, input({ punch: true }));
    resetSimulation(sim);
    expect(sim.player.stunt.kind).toBeNull();
    expect(sim.combat.bufferedAttack).toBeNull();
  });

  it('lunges into a jab without changing the hit', () => {
    const sim = flatSim();
    const { sinks, hits } = counting();
    placeDummy(sim, 0, -1.9);
    advance(sim, sinks, input({ punch: true }));
    advanceUntil(sim, sinks, () => sim.combat.phase === 'recovery');
    expect(hits).toHaveLength(1);
    expect(Math.abs(-sim.player.pos.z - 0.35)).toBeLessThan(0.02);
  });

  it('stops the lunge on a jump and on reset', () => {
    const sim = flatSim(0);
    const sinks = recorder();
    advance(sim, sinks, input({ punch: true }));
    advanceUntil(sim, sinks, () => sim.combat.phase === 'active');
    expect(sim.lunge.remaining).toBeGreaterThan(0);
    const z = sim.player.pos.z;
    advance(sim, sinks, pressing({ jump: true }));
    expect(sim.lunge.remaining).toBe(0);
    expect(sim.player.pos.z).toBe(z);

    sim.lunge.remaining = 1;
    resetSimulation(sim);
    expect(sim.lunge.remaining).toBe(0);
  });
});
