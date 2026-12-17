import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './agents/agent-types';
import { claimNearestCivilian } from './characters/civilians';
import { buildWorld } from './collision';
import type { IncomingHit, ParryResult } from './combat';
import { AGENT, CITY, COMBAT, DEATH } from './config';
import type { CombatInput } from './input';
import type { GameEvent } from './player';
import { frozenProjectileCount } from './projectiles';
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
