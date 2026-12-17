import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Box, buildWorld } from '../collision';
import type { HitEvent } from '../combat';
import { AGENT, PLAYER } from '../config';
import {
  type AgentEvent,
  applyHitToAgentState,
  applyImpactToAgentState,
  applyParryToAgentState,
  createAgentState,
  isTargetable,
  type NeoSnapshot,
  planLeap,
  updateAgentAi,
} from './agent-ai';

const DT = 1 / 120;

function flatWorld(boxes: Box[] = []): ReturnType<typeof buildWorld> {
  return buildWorld(boxes, 40);
}

function neoAt(pos: Vector3, extras: Partial<NeoSnapshot> = {}): NeoSnapshot {
  return {
    pos,
    forward: new Vector3(0, 0, -1),
    mode: 'ground',
    attackPhase: 'none',
    attackSerial: 0,
    roofHeight: 0,
    ...extras,
  };
}

function step(
  agent: ReturnType<typeof createAgentState>,
  world: ReturnType<typeof buildWorld>,
  neo: NeoSnapshot,
  seconds: number,
  rng: () => number = () => 0.5,
  events: AgentEvent[] = [],
  gunsEnabled = true,
): AgentEvent[] {
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(DT, left);
    updateAgentAi(
      agent,
      { world, neo, rng, gunsEnabled },
      dt,
      (e) => events.push(e),
    );
    left -= dt;
  }
  return events;
}

function kickHit(knockback: Vector3, damage = 0.35): HitEvent {
  return {
    targetId: 'agent-0',
    attack: 'kick',
    comboStep: 1,
    damage,
    knockback,
    hitPos: new Vector3(),
    counter: false,
  };
}

describe('agent-ai', () => {
  it('enters melee_combo and emits telegraph then one melee_strike', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    const neo = neoAt(new Vector3(0, 0, -2));
    const events: AgentEvent[] = [];
    step(agent, world, neo, DT, () => 0.5, events);

    expect(agent.state).toBe('melee_combo');
    expect(events.some((e) => e.type === 'telegraph')).toBe(true);
    expect(agent.pose.phase).toBe('windup');
    expect(agent.pose.phaseDuration).toBe(AGENT.meleeWindupSec);

    step(agent, world, neo, AGENT.meleeWindupSec, () => 0.5, events);
    const strikes = events.filter((e) => e.type === 'melee_strike');
    expect(strikes).toHaveLength(1);
    const strike = strikes[0];
    if (strike?.type !== 'melee_strike') throw new Error('missing strike');
    expect(strike.hit.kind).toBe('melee');
    expect(strike.hit.damage).toBe(0.12);
    const toNeo = new Vector3(0, 0, -1);
    expect(strike.hit.dir.dot(toNeo)).toBeGreaterThan(0.99);
  });

  it('parry staggers through the active window then recovers to pursue', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    const neo = neoAt(new Vector3(0, 0, -2));
    step(agent, world, neo, DT);
    applyParryToAgentState(agent);
    expect(agent.state).toBe('staggered');
    expect(agent.stateTimer).toBeCloseTo(AGENT.staggerSec, 5);

    const events: AgentEvent[] = [];
    step(agent, world, neo, 0.89, () => 0.5, events);
    expect(events.some((e) => e.type === 'melee_strike')).toBe(false);
    expect(agent.state).toBe('staggered');

    step(agent, world, neo, 0.02);
    expect(agent.state).toBe('recover');
    step(agent, world, neo, AGENT.recoverSec);
    expect(agent.state).toBe('pursue');

    const idle = createAgentState('agent-1', new Vector3(0, 0, 0), 0);
    applyParryToAgentState(idle);
    expect(idle.state).toBe('pursue');
  });

  it('kick knockback wall-slams then downs, kip-ups, and returns; punch does not slam', () => {
    const wall: Box = { minX: 5, maxX: 20, minZ: -10, maxZ: 10, height: 30 };
    const world = flatWorld([wall]);
    const agent = createAgentState('agent-0', new Vector3(4.5, 0, 0), 0);
    applyHitToAgentState(agent, kickHit(new Vector3(11, 0, 0)));
    expect(agent.health).toBeCloseTo(0.65, 5);
    expect(agent.state).toBe('knockback');

    const events: AgentEvent[] = [];
    const farNeo = neoAt(new Vector3(-40, 0, 0));
    step(agent, world, farNeo, 2.5, () => 0.5, events);
    const slams = events.filter((e) => e.type === 'wall_slam');
    expect(slams.length).toBeGreaterThanOrEqual(1);
    const slam = slams[0];
    if (slam?.type !== 'wall_slam') throw new Error('missing slam');
    expect(slam.speed).toBeGreaterThanOrEqual(11);
    expect(agent.health).toBeCloseTo(0.5, 5);
    expect(events.some((e) => e.type === 'downed')).toBe(true);
    expect(events.some((e) => e.type === 'kip_up')).toBe(true);
    expect(['pursue', 'ranged_fire', 'patrol']).toContain(agent.state);

    const punchAgent = createAgentState('agent-1', new Vector3(4.5, 0, 0), 0);
    applyHitToAgentState(punchAgent, {
      ...kickHit(new Vector3(3.5, 0, 0), 0.18),
      attack: 'punch',
    });
    const punchEvents: AgentEvent[] = [];
    step(punchAgent, world, neoAt(new Vector3(0, 0, 0)), 1.5, () => 0.5, punchEvents);
    expect(punchEvents.some((e) => e.type === 'wall_slam')).toBe(false);
  });

  it('defeats at low health after landing and is not targetable', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    agent.health = 0.1;
    applyHitToAgentState(agent, kickHit(new Vector3(2, 0, 0)));
    const events: AgentEvent[] = [];
    step(agent, world, neoAt(new Vector3(10, 0, 0)), 3, () => 0.5, events);
    expect(events.filter((e) => e.type === 'defeated')).toHaveLength(1);
    expect(agent.state).toBe('defeated');
    expect(isTargetable(agent)).toBe(false);
  });

  it('dodges once per attack serial with chance and cooldown', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, -2), 0);
    const neo = neoAt(new Vector3(0, 0, 0), {
      attackPhase: 'windup',
      attackSerial: 1,
      forward: new Vector3(0, 0, -1),
    });
    const start = agent.pos.clone();
    step(agent, world, neo, DT, () => 0.1);
    expect(agent.state).toBe('dodge');
    expect(agent.aiming).toBe(false);
    expect(agent.pose.phase).toBe('none');

    step(agent, world, neo, AGENT.dodgeSec, () => 0.1);
    const disp = Math.hypot(agent.pos.x - start.x, agent.pos.z - start.z);
    expect(disp).toBeCloseTo(AGENT.dodgeDistance, 1);
    const along = new Vector3(agent.pos.x - start.x, 0, agent.pos.z - start.z);
    expect(Math.abs(along.dot(new Vector3(0, 0, -1)))).toBeLessThan(0.2);

    const miss = createAgentState('agent-1', new Vector3(0, 0, -2), 0);
    step(miss, world, neo, DT, () => 0.9);
    expect(miss.state).toBe('melee_combo');
    miss.state = 'pursue';
    miss.pose.phase = 'none';
    for (let i = 0; i < 10; i += 1) {
      updateAgentAi(
        miss,
        { world, neo, rng: () => 0.1, gunsEnabled: true },
        DT,
        () => {},
      );
    }
    expect(miss.state).not.toBe('dodge');

    miss.dodgeCooldown = 0;
    const neo2 = { ...neo, attackSerial: 2 };
    step(miss, world, neo2, DT, () => 0.1);
    expect(miss.state).toBe('dodge');

    const staggered = createAgentState('agent-2', new Vector3(0, 0, -2), 0);
    staggered.state = 'staggered';
    staggered.stateTimer = 0.5;
    step(staggered, world, neo2, DT, () => 0.1);
    expect(staggered.state).toBe('staggered');
  });

  it('planLeap accepts reachable roofs and rejects over-rise / over-run', () => {
    const roof: Box = { minX: 10, maxX: 40, minZ: -15, maxZ: 15, height: 30 };
    const world = flatWorld([roof]);
    const plan = planLeap(world, new Vector3(0, 0, 0), new Vector3(20, 30, 0), 30.5);
    expect(plan).not.toBeNull();
    expect(plan?.landing.y).toBe(30);
    expect(plan?.landing.x).toBeGreaterThanOrEqual(10);
    expect(plan?.landing.x).toBeLessThanOrEqual(40);
    expect(plan?.durationSec).toBeGreaterThan(0);

    expect(
      planLeap(
        flatWorld([{ minX: 10, maxX: 40, minZ: -15, maxZ: 15, height: 200 }]),
        new Vector3(0, 0, 0),
        new Vector3(20, 200, 0),
        200.5,
      ),
    ).toBeNull();

    expect(
      planLeap(
        flatWorld([{ minX: 50, maxX: 80, minZ: -15, maxZ: 15, height: 20 }]),
        new Vector3(0, 0, 0),
        new Vector3(65, 20, 0),
        20.5,
      ),
    ).toBeNull();

    const tall: Box = { minX: 10, maxX: 40, minZ: -15, maxZ: 15, height: 30 };
    const next: Box = { minX: 40, maxX: 70, minZ: -15, maxZ: 15, height: 40 };
    const roofWorld = flatWorld([tall, next]);
    const fromRoof = planLeap(
      roofWorld,
      new Vector3(20, 30, 0),
      new Vector3(55, 40, 0),
      40.5,
    );
    expect(fromRoof).not.toBeNull();

    const ledge: Box = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, height: 10 };
    const fallWorld = flatWorld([ledge]);
    const walker = createAgentState('agent-0', new Vector3(4.5, 10, 0), 0);
    walker.state = 'pursue';
    const neo = neoAt(new Vector3(20, 0, 0));
    step(walker, fallWorld, neo, 2);
    expect(walker.pos.y).toBeLessThan(1);
    expect(walker.grounded).toBe(true);
  });

  it('planLeap raises the apex until the arc clears the near facade', () => {
    const roof: Box = { minX: 10, maxX: 40, minZ: -15, maxZ: 15, height: 30 };
    const plan = planLeap(
      flatWorld([roof]),
      new Vector3(0, 0, 0),
      new Vector3(20, 30, 0),
      30.5,
    );
    if (!plan) throw new Error('missing plan');
    const tWall = (roof.minX - AGENT.radius) / plan.vel.x;
    const yAtWall = plan.vel.y * tWall - 0.5 * PLAYER.gravity * tWall * tWall;
    expect(yAtWall).toBeGreaterThan(roof.height + AGENT.radius);
  });

  it('a weak dive-bomb impact still launches before the agent goes down', () => {
    const agent = createAgentState('agent-0', new Vector3(11.5, 0, 0), 0);
    agent.state = 'pursue';
    applyImpactToAgentState(agent, new Vector3(0, 0, 0), 1);
    const events = step(agent, flatWorld(), neoAt(new Vector3(0, 0, 0)), DT);
    expect(agent.state).toBe('knockback');
    expect(agent.pos.y).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'downed')).toBe(false);
  });

  it('collision and vertical passes: blocked dodge, wall-safe dodge, roof knockback, roof chase', () => {
    const left: Box = { minX: -10, maxX: -1, minZ: -5, maxZ: 5, height: 20 };
    const right: Box = { minX: 1, maxX: 10, minZ: -5, maxZ: 5, height: 20 };
    const gapWorld = flatWorld([left, right]);
    const trapped = createAgentState('agent-0', new Vector3(0, 0, -2), 0);
    const neoFlank = neoAt(new Vector3(0, 0, 0), {
      attackPhase: 'windup',
      attackSerial: 1,
      forward: new Vector3(0, 0, -1),
    });
    step(trapped, gapWorld, neoFlank, DT, () => 0.1);
    expect(trapped.state).not.toBe('dodge');
    expect(trapped.dodgeCooldown).toBe(0);
    expect(trapped.lastDodgeRollSerial).toBe(1);

    const openWorld = flatWorld([left]);
    const nearWall = createAgentState('agent-1', new Vector3(0, 0, -2), 0);
    step(nearWall, openWorld, neoFlank, DT, () => 0.1);
    expect(nearWall.state).toBe('dodge');
    for (let i = 0; i < 30; i += 1) {
      updateAgentAi(
        nearWall,
        { world: openWorld, neo: neoFlank, rng: () => 0.1, gunsEnabled: true },
        DT,
        () => {},
      );
      for (const box of openWorld.boxes) {
        const inside =
          nearWall.pos.x > box.minX &&
          nearWall.pos.x < box.maxX &&
          nearWall.pos.z > box.minZ &&
          nearWall.pos.z < box.maxZ &&
          nearWall.pos.y < box.height;
        expect(inside).toBe(false);
      }
    }

    const roof: Box = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, height: 10 };
    const roofWorld = flatWorld([roof]);
    const kb = createAgentState('agent-2', new Vector3(4.7, 10, 0), 0);
    kb.state = 'knockback';
    kb.grounded = true;
    kb.vel.set(6, 0, 0);
    let firstAirSpeed = -1;
    let laterAirSpeed = -1;
    for (let i = 0; i < 120; i += 1) {
      updateAgentAi(
        kb,
        {
          world: roofWorld,
          neo: neoAt(new Vector3(0, 0, 0)),
          rng: () => 0.5,
          gunsEnabled: true,
        },
        DT,
        () => {},
      );
      if (!kb.grounded && kb.pos.y > 1) {
        const speed = Math.hypot(kb.vel.x, kb.vel.z);
        if (firstAirSpeed < 0) firstAirSpeed = speed;
        laterAirSpeed = speed;
      }
    }
    expect(firstAirSpeed).toBeGreaterThan(0);
    expect(Math.abs(laterAirSpeed - firstAirSpeed)).toBeLessThan(0.05);
    expect(kb.pos.y).toBeLessThan(0.1);

    const chaser = createAgentState('agent-3', new Vector3(4.5, 10, 0), 0);
    chaser.state = 'pursue';
    const target = neoAt(new Vector3(30, 0, 0));
    const startX = chaser.pos.x;
    step(chaser, roofWorld, target, 1.5);
    expect(chaser.pos.x).toBeGreaterThan(startX);
    expect(chaser.pos.y).toBeLessThan(10);
  });

  it('enters ranged_fire with LOS and fires within aim spread; blocked LOS holds pursue', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    agent.fireCooldown = 0;
    const neo = neoAt(new Vector3(0, 0, -30));
    const events: AgentEvent[] = [];
    step(agent, world, neo, DT, () => 0.5, events);
    expect(agent.state).toBe('ranged_fire');
    expect(agent.aiming).toBe(true);

    step(agent, world, neo, AGENT.drawSec + DT, () => 0.5, events);
    const fires = events.filter((e) => e.type === 'fire');
    expect(fires).toHaveLength(1);
    const fire = fires[0];
    if (fire?.type !== 'fire') throw new Error('missing fire');
    expect(fire.dir.length()).toBeCloseTo(1, 5);
    const toChest = neoChest(neo.pos).sub(fire.muzzle).normalize();
    expect(fire.dir.angleTo(toChest)).toBeLessThanOrEqual(
      AGENT.aimSpread * Math.SQRT2 + 1e-3,
    );

    const wall: Box = { minX: -5, maxX: 5, minZ: -20, maxZ: -10, height: 10 };
    const blocked = createAgentState('agent-1', new Vector3(0, 0, 0), 0);
    blocked.fireCooldown = 0;
    step(blocked, flatWorld([wall]), neo, DT);
    expect(blocked.state).toBe('pursue');
  });

  it('does not enter ranged_fire or emit fire when gunsEnabled is false', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    agent.fireCooldown = 0;
    const neo = neoAt(new Vector3(0, 0, -30));
    const events: AgentEvent[] = [];
    step(agent, world, neo, AGENT.drawSec + DT * 2, () => 0.5, events, false);
    expect(agent.state).toBe('pursue');
    expect(agent.aiming).toBe(false);
    expect(events.filter((e) => e.type === 'fire')).toHaveLength(0);
  });

  it('aborts ranged_fire to pursue when gunsEnabled flips off mid-draw', () => {
    const world = flatWorld();
    const agent = createAgentState('agent-0', new Vector3(0, 0, 0), 0);
    agent.fireCooldown = 0;
    const neo = neoAt(new Vector3(0, 0, -30));
    step(agent, world, neo, DT, () => 0.5);
    expect(agent.state).toBe('ranged_fire');
    expect(agent.aiming).toBe(true);

    const events: AgentEvent[] = [];
    step(agent, world, neo, DT, () => 0.5, events, false);
    expect(agent.state).toBe('pursue');
    expect(agent.aiming).toBe(false);
    expect(events.filter((e) => e.type === 'fire')).toHaveLength(0);
  });
});

function neoChest(p: Vector3): Vector3 {
  return new Vector3(p.x, p.y + 1.7 * 0.82, p.z);
}
