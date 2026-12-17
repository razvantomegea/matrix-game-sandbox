import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { claimNearestCivilian, createCivilianSystem } from '../characters/civilians';
import { generateCityLayout, mulberry32 } from '../city-layout';
import { buildWorld } from '../collision';
import { AGENT, CITY, PROJECTILE } from '../config';
import type { AgentEvent } from './agent-ai';
import {
  abortAgentGuns,
  activeAgentCount,
  agentTargets,
  applyHitToAgent,
  createAgentSystem,
  pickStreetSpawn,
  resetAgentSystem,
  threatAngle,
  triggerDebugBurst,
  updateAgents,
} from './agent-system';

const P = CITY.blockSize + CITY.streetWidth;

function cityWorld(seed = CITY.seed) {
  const layout = generateCityLayout(mulberry32(seed));
  return buildWorld(layout.boxes, 40);
}

function streetOff(v: number): number {
  return Math.abs(v - Math.round(v / P) * P);
}

function neoSnap(pos = new Vector3(0, 0, 0), forward = new Vector3(0, 0, -1)) {
  return {
    pos,
    forward,
    mode: 'ground' as const,
    attackPhase: 'none' as const,
    attackSerial: 0,
    roofHeight: 0,
  };
}

describe('agent-system', () => {
  it('spawns 4 agents on street centerlines and handles city-edge / sMin=0 cases', () => {
    const world = cityWorld();
    const neo = new Vector3(0, 0, 0);
    const forward = new Vector3(0, 0, -1);
    const sys = createAgentSystem(world, 1, neo, forward);
    expect(sys.agents).toHaveLength(4);
    expect(sys.agents.map((a) => a.id)).toEqual([
      'agent-0',
      'agent-1',
      'agent-2',
      'agent-3',
    ]);
    for (const a of sys.agents) {
      for (const box of world.boxes) {
        const inside =
          a.pos.x > box.minX &&
          a.pos.x < box.maxX &&
          a.pos.z > box.minZ &&
          a.pos.z < box.maxZ;
        expect(inside).toBe(false);
      }
      expect(Math.min(streetOff(a.pos.x), streetOff(a.pos.z))).toBeLessThanOrEqual(
        10 + AGENT.radius,
      );
    }

    const edgeRng = mulberry32(42);
    for (let i = 0; i < 16; i += 1) {
      const c = pickStreetSpawn(world, new Vector3(790, 0, 0), forward, edgeRng);
      expect(Number.isFinite(c.x)).toBe(true);
      expect(Number.isFinite(c.z)).toBe(true);
      expect(Math.abs(c.x)).toBeLessThanOrEqual(800);
      expect(Math.abs(c.z)).toBeLessThanOrEqual(800);
    }

    const midRng = mulberry32(7);
    for (let i = 0; i < 16; i += 1) {
      const c = pickStreetSpawn(world, new Vector3(0, 0, 40), forward, midRng);
      expect(Number.isFinite(c.x) && Number.isFinite(c.z)).toBe(true);
      const d = Math.hypot(c.x, c.z - 40);
      expect(d).toBeGreaterThanOrEqual(34.5);
      expect(d).toBeLessThanOrEqual(70.5);
    }
  });

  it('agentTargets excludes defeated and morphing', () => {
    const world = cityWorld();
    const sys = createAgentSystem(
      world,
      2,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      2,
    );
    const a0 = sys.agents[0];
    const a1 = sys.agents[1];
    if (!a0 || !a1) throw new Error('missing');
    a0.state = 'defeated';
    a1.state = 'morphing';
    expect(agentTargets(sys)).toHaveLength(0);
    a1.state = 'pursue';
    expect(agentTargets(sys)).toHaveLength(1);
  });

  it('defeat tallies, morphs via civilian, then pursues at full health', () => {
    const world = cityWorld();
    const neo = new Vector3(0, 0, 0);
    const civilians = createCivilianSystem(world);
    const near = civilians.agents[0];
    if (!near) throw new Error('no civilian');
    near.pos.set(5, 0, 5);

    const sys = createAgentSystem(world, 3, neo, new Vector3(0, 0, -1), 1);
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.state = 'defeated';
    sys.respawnTimers[0] = AGENT.respawnDelaySec;
    sys.defeatedCount = 1;

    const events: AgentEvent[] = [];
    const ctx = {
      world,
      neo: neoSnap(neo),
      civilians,
      emit: (e: AgentEvent) => events.push(e),
    };
    updateAgents(sys, ctx, AGENT.respawnDelaySec);
    const morph = events.find((e) => e.type === 'morph_start');
    expect(morph).toBeDefined();
    if (morph?.type === 'morph_start') {
      expect(morph.civilianId).toBe(near.id);
    }
    expect(near.state).toBe('claimed');
    expect(agent.state).toBe('morphing');

    updateAgents(sys, ctx, AGENT.morphSec);
    expect(agent.state).toBe('pursue');
    expect(agent.health).toBe(1);
  });

  it('replaces with street spawn when no civilian in range', () => {
    const world = cityWorld();
    const neo = new Vector3(0, 0, 0);
    const forward = new Vector3(0, 0, -1);
    const civilians = createCivilianSystem(world);
    for (const c of civilians.agents) {
      c.pos.set(500, 0, 500);
    }
    const sys = createAgentSystem(world, 4, neo, forward, 1);
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.state = 'defeated';
    sys.respawnTimers[0] = 0.01;
    const events: AgentEvent[] = [];
    updateAgents(
      sys,
      { world, neo: neoSnap(neo, forward), civilians, emit: (e) => events.push(e) },
      0.02,
    );
    const morph = events.find((e) => e.type === 'morph_start');
    expect(morph?.type === 'morph_start' && morph.civilianId).toBeNull();
    const d = Math.hypot(agent.pos.x - neo.x, agent.pos.z - neo.z);
    expect(d).toBeGreaterThanOrEqual(34.5);
    expect(d).toBeLessThanOrEqual(70.5);
  });

  it('lost replacement does not increment defeatedCount', () => {
    const world = cityWorld();
    const civilians = createCivilianSystem(world);
    const sys = createAgentSystem(
      world,
      5,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      1,
    );
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.pos.set(0, 0, 0);
    const before = sys.defeatedCount;
    const neo = neoSnap(new Vector3(0, 0, 250));
    let t = 0;
    while (t < AGENT.lostSec + 0.05) {
      updateAgents(sys, { world, neo, civilians, emit: () => {} }, 1 / 120);
      t += 1 / 120;
      if (agent.state === 'morphing') break;
    }
    expect(sys.defeatedCount).toBe(before);
    expect(agent.state).toBe('morphing');
  });

  it('releases claimed civilian on defeat', () => {
    const world = cityWorld();
    const civilians = createCivilianSystem(world);
    const civ = civilians.agents[0];
    if (!civ) throw new Error('missing');
    const claimed = claimNearestCivilian(civilians, civ.pos, 1);
    expect(claimed).not.toBeNull();
    const sys = createAgentSystem(
      world,
      6,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      1,
    );
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.claimedCivilianId = claimed?.id ?? null;
    agent.state = 'knockback';
    agent.health = 0;
    agent.grounded = true;
    agent.vel.set(0, 0, 0);
    agent.pos.set(0, 0, 0);
    updateAgents(
      sys,
      {
        world,
        neo: neoSnap(),
        civilians,
        emit: () => {},
      },
      1 / 120,
    );
    expect(agent.state).toBe('defeated');
    expect(civ.state).toBe('walk');
  });

  it('debug burst fires 3 rounds and clears on hit', () => {
    const world = buildWorld([], 40);
    const civilians = createCivilianSystem(world);
    const sys = createAgentSystem(
      world,
      7,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      1,
    );
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.pos.set(0, 0, -10);
    agent.state = 'pursue';
    triggerDebugBurst(sys, new Vector3(0, 0, 0));
    expect(agent.burstRemaining).toBe(PROJECTILE.burstCount);

    const events: AgentEvent[] = [];
    const dt = 1 / 120;
    updateAgents(
      sys,
      { world, neo: neoSnap(), civilians, emit: (e) => events.push(e) },
      dt,
    );
    expect(events.filter((e) => e.type === 'fire')).toHaveLength(1);

    applyHitToAgent(sys, {
      targetId: agent.id,
      attack: 'kick',
      comboStep: 1,
      damage: 0.1,
      knockback: new Vector3(1, 0, 0),
      hitPos: agent.pos.clone(),
      counter: false,
    });
    expect(agent.burstRemaining).toBe(0);
    const before = events.filter((e) => e.type === 'fire').length;
    for (let i = 0; i < 40; i += 1) {
      updateAgents(
        sys,
        { world, neo: neoSnap(), civilians, emit: (e) => events.push(e) },
        dt,
      );
    }
    expect(events.filter((e) => e.type === 'fire').length).toBe(before);
  });

  it('fires exactly 3 burst rounds over the interval when uninterrupted', () => {
    const world = buildWorld([], 40);
    const civilians = createCivilianSystem(world);
    const sys = createAgentSystem(
      world,
      8,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      1,
    );
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.pos.set(0, 0, -10);
    agent.state = 'pursue';
    agent.fireCooldown = 99;
    triggerDebugBurst(sys, new Vector3(0, 0, 0));
    const events: AgentEvent[] = [];
    const dt = 1 / 120;
    const total = PROJECTILE.burstIntervalSec * PROJECTILE.burstCount + 0.05;
    for (let t = 0; t < total; t += dt) {
      updateAgents(
        sys,
        { world, neo: neoSnap(), civilians, emit: (e) => events.push(e) },
        dt,
      );
    }
    expect(events.filter((e) => e.type === 'fire')).toHaveLength(3);
  });

  it('abortAgentGuns clears aim, burst, and ranged_fire; debug burst still fires while gunsEnabled false', () => {
    const world = buildWorld([], 40);
    const civilians = createCivilianSystem(world);
    const sys = createAgentSystem(
      world,
      11,
      new Vector3(0, 0, 0),
      new Vector3(0, 0, -1),
      1,
    );
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing');
    agent.pos.set(0, 0, -20);
    agent.state = 'ranged_fire';
    agent.aiming = true;
    agent.stateTimer = 1;
    agent.burstRemaining = 2;
    agent.burstTimer = 0.1;

    abortAgentGuns(sys);
    expect(agent.state).toBe('pursue');
    expect(agent.aiming).toBe(false);
    expect(agent.burstRemaining).toBe(0);
    expect(agent.burstTimer).toBe(0);

    triggerDebugBurst(sys, new Vector3(0, 0, 0));
    const events: AgentEvent[] = [];
    updateAgents(
      sys,
      {
        world,
        neo: neoSnap(),
        civilians,
        gunsEnabled: false,
        emit: (e) => events.push(e),
      },
      1 / 120,
    );
    expect(events.filter((e) => e.type === 'fire')).toHaveLength(1);
    expect(agent.state).not.toBe('ranged_fire');
  });

  it('threatAngle matches ahead / right / behind', () => {
    const origin = new Vector3(0, 0, 0);
    expect(threatAngle(0, origin, new Vector3(1, 0, 0))).toBeCloseTo(Math.PI / 2, 5);
    expect(threatAngle(0, origin, new Vector3(0, 0, -1))).toBeCloseTo(0, 5);
    expect(Math.abs(threatAngle(0, origin, new Vector3(0, 0, 1)))).toBeCloseTo(
      Math.PI,
      5,
    );
  });

  it('resetAgentSystem preserves slot count for 1 and 4 agents', () => {
    const world = cityWorld();
    const civilians = createCivilianSystem(world);
    for (const count of [1, 4]) {
      const sys = createAgentSystem(
        world,
        9 + count,
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
        count,
      );
      sys.defeatedCount = 3;
      const first = sys.agents[0];
      if (!first) throw new Error('missing agent');
      first.state = 'defeated';
      first.lastDodgeRollSerial = 3;
      resetAgentSystem(
        sys,
        world,
        civilians,
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
      );
      expect(sys.agents).toHaveLength(count);
      expect(activeAgentCount(sys)).toBe(count);
      expect(sys.defeatedCount).toBe(0);
      for (const a of sys.agents) {
        expect(a.state).toBe('pursue');
        expect(a.health).toBe(1);
        expect(a.lastDodgeRollSerial).toBe(-1);
      }
    }
  });
});
