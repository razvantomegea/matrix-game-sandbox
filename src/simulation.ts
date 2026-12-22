import { Vector3 } from 'three';
import {
  type AgentSystem,
  abortAgentGuns,
  agentTargets,
  applyHitToAgent,
  applyImpactToAgents,
  applyParryToAgent,
  createAgentSystem,
  resetAgentSystem,
  triggerDebugBurst,
  updateAgents,
} from './agents/agent-system';
import type { AgentEvent, NeoSnapshot } from './agents/agent-types';
import {
  type CivilianSystem,
  createCivilianSystem,
  notifyCivilianHazard,
  releaseCivilian,
  updateCivilians,
} from './characters/civilians';
import { groundHeightAt, resolveCollisions, type World } from './collision';
import {
  type AttackPhase,
  type CombatState,
  createCombatState,
  evaluateIncomingHit,
  type HitEvent,
  type IncomingHit,
  type ParryResult,
  sweepRadialHits,
  updateCombat,
} from './combat';
import { AGENT, DEATH, PLAYER, PROJECTILE, STUNT, TIME } from './config';
import type { CombatInput } from './input';
import {
  copyPlayerState,
  createPlayerState,
  type GameEvent,
  type Intent,
  type PlayerState,
  updatePlayer,
} from './player';
import {
  canStopBullets,
  createProjectileSystem,
  type ProjectileSystem,
  spawnProjectile,
  updateProjectiles,
} from './projectiles';
import {
  cancelStrikeLunge,
  createStrikeLunge,
  planStrikeLunge,
  type StrikeLunge,
  stepStrikeLunge,
} from './strike-lunge';
import { stuntHitHeight, stuntProgress } from './stunts';
import { createTimeScale, type TimeScale, toggle } from './timescale';

export type LifePhase = 'alive' | 'dying' | 'dead';

export interface Simulation {
  world: World;
  player: PlayerState;
  previous: PlayerState;
  combat: CombatState;
  projectiles: ProjectileSystem;
  timeScale: TimeScale;
  civilians: CivilianSystem;
  agents: AgentSystem;
  playerForward: Vector3;
  lastMove: { x: number; z: number };
  stoppingBullets: boolean;
  gunsEnabled: boolean;
  life: LifePhase;
  dyingTimer: number;
  neoAttackSerial: number;
  lunge: StrikeLunge;
  prevNeoPhase: AttackPhase;
}

export interface SimulationSinks {
  onGameEvent(e: GameEvent): void;
  onAgentEvent(e: AgentEvent): void;
  onSwing(kind: 'punch' | 'kick', comboStep: number): void;
  onPlayerHitLanded(hit: HitEvent): void;
  onIncomingResolved(incoming: IncomingHit, result: ParryResult, hitPos: Vector3): void;
  onRipple(pos: Vector3, dir: Vector3, slowFactor: number): void;
  onWorldImpact(pos: Vector3, dir: Vector3): void;
  onWhiz(pos: Vector3): void;
  onDropFrozen(count: number): void;
  onDeath(): void;
}

export interface StepInput {
  intent: Intent;
  combat: CombatInput;
}

const CIVILIAN_SEED_MASK = 0x4c1b;

const NEUTRAL_COMBAT: Readonly<CombatInput> = {
  punch: false,
  kick: false,
  guard: false,
  stopBullets: false,
  debugBurst: false,
};

function neutralIntent(): Intent {
  return {
    move: { x: 0, z: 0 },
    yawDelta: 0,
    pitchDelta: 0,
    sprint: false,
    jump: false,
    doubleTap: false,
    ascend: false,
    descend: false,
  };
}

function updateForward(player: PlayerState, out: Vector3): void {
  const cosPitch = Math.cos(player.pitch);
  out.set(
    -Math.sin(player.yaw) * cosPitch,
    Math.sin(player.pitch),
    -Math.cos(player.yaw) * cosPitch,
  );
}

export function createSimulation(
  world: World,
  seed: number,
  options?: { agentCount?: number },
): Simulation {
  const player = createPlayerState(new Vector3(0, 0, 0));
  const previous = createPlayerState();
  copyPlayerState(previous, player);
  const playerForward = new Vector3();
  updateForward(player, playerForward);
  return {
    world,
    player,
    previous,
    combat: createCombatState(),
    projectiles: createProjectileSystem(),
    timeScale: createTimeScale(),
    civilians: createCivilianSystem(world, seed ^ CIVILIAN_SEED_MASK),
    agents: createAgentSystem(
      world,
      seed,
      player.pos,
      playerForward,
      options?.agentCount ?? AGENT.count,
    ),
    playerForward,
    lastMove: { x: 0, z: 0 },
    stoppingBullets: false,
    gunsEnabled: true,
    life: 'alive',
    dyingTimer: 0,
    neoAttackSerial: 0,
    lunge: createStrikeLunge(),
    prevNeoPhase: 'none',
  };
}

export function toggleGunsEnabled(sim: Simulation): boolean {
  sim.gunsEnabled = !sim.gunsEnabled;
  if (!sim.gunsEnabled) abortAgentGuns(sim.agents);
  return sim.gunsEnabled;
}

export function stepSimulation(
  sim: Simulation,
  stepDt: number,
  input: StepInput,
  sinks: SimulationSinks,
): void {
  const { world, player, combat, civilians, agents, timeScale } = sim;
  if (combat.hitStopTimer > 0) return;
  if (sim.life === 'dead') return;

  copyPlayerState(sim.previous, player);

  const alive = sim.life === 'alive';
  const scale = alive ? 1 : DEATH.timeScale;
  const playerDt = stepDt * timeScale.player * scale;
  const worldDt = stepDt * timeScale.world * scale;

  const intent = alive ? input.intent : neutralIntent();
  const combatInput = alive ? input.combat : NEUTRAL_COMBAT;

  if (combatInput.debugBurst) {
    triggerDebugBurst(agents, player.pos);
  }

  sim.lastMove = intent.move;
  player.stunt.blocked = combat.phase === 'windup' || combat.phase === 'active';
  updatePlayer(player, intent, world, playerDt, (e) => {
    sinks.onGameEvent(e);
    if (e.type === 'launch' || e.type === 'impact' || e.type === 'boom') {
      notifyCivilianHazard(civilians, e.type, e.pos);
    }
    if (e.type === 'impact') {
      applyImpactToAgents(agents, e.pos, e.strength);
    }
  });
  updateForward(player, sim.playerForward);

  if (alive) {
    updateCombat(combat, combatInput, playerDt, {
      playerPos: player.pos,
      yaw: player.yaw,
      pitch: player.pitch,
      targets: agentTargets(agents),
      strikesSuspended: player.stunt.kind !== null,
      onSwing: (kind, comboStep) => {
        sinks.onSwing(kind, comboStep);
        notifyCivilianHazard(civilians, 'combat', player.pos);
      },
      onHit: (hit) => {
        applyHitToAgent(agents, hit);
        sinks.onPlayerHitLanded(hit);
      },
    });
    applySweep(sim, sinks);
    if (combat.phase === 'windup' && sim.prevNeoPhase !== 'windup') {
      sim.neoAttackSerial += 1;
    }
    updateLunge(sim, playerDt);
    sim.prevNeoPhase = combat.phase;
  }

  const neo: NeoSnapshot = {
    pos: player.pos,
    forward: sim.playerForward,
    mode: player.mode,
    attackPhase: combat.phase,
    attackSerial: sim.neoAttackSerial,
    roofHeight: groundHeightAt(world, player.pos.x, player.pos.z, player.pos.y),
  };
  updateAgents(
    agents,
    {
      world,
      neo,
      civilians,
      gunsEnabled: sim.gunsEnabled,
      emit: (e) => handleAgentEvent(sim, e, sinks),
    },
    worldDt,
  );

  updateCivilians(civilians, world, player.pos, worldDt);

  sim.stoppingBullets =
    alive && canStopBullets(combatInput.stopBullets, timeScale.active);
  const slowFactor = Math.max(
    0,
    Math.min(1, (1 - timeScale.world) / (1 - TIME.worldSlow)),
  );
  updateProjectiles(sim.projectiles, {
    worldDt,
    realDt: stepDt,
    world,
    playerPos: player.pos,
    playerForward: sim.playerForward,
    playerHeight: stuntHitHeight(player.stunt),
    freezeActive: sim.stoppingBullets,
    onRipple: (pos, dir) => sinks.onRipple(pos, dir, slowFactor),
    onPlayerHit: (incoming, hitPos) => {
      if (sim.life !== 'alive') return;
      const result = evaluateIncomingHit(combat, incoming, sim.playerForward);
      sinks.onIncomingResolved(incoming, result, hitPos);
    },
    onWorldImpact: (pos, dir) => sinks.onWorldImpact(pos, dir),
    onWhiz: (pos) => sinks.onWhiz(pos),
    onDropFrozen: (count) => sinks.onDropFrozen(count),
  });

  if (sim.life === 'alive' && combat.health <= 0) {
    sim.life = 'dying';
    sim.dyingTimer = DEATH.dyingSec;
    if (timeScale.active) toggle(timeScale);
  } else if (sim.life === 'dying') {
    sim.dyingTimer -= stepDt;
    if (sim.dyingTimer <= 0) {
      sim.life = 'dead';
      sinks.onDeath();
    }
  }
}

function applySweep(sim: Simulation, sinks: SimulationSinks): void {
  const { player, agents } = sim;
  const { stunt } = player;
  if (
    stunt.kind !== 'sweep' ||
    stunt.sweepHitDone ||
    stuntProgress(stunt) < STUNT.sweepHitAt
  ) {
    return;
  }
  stunt.sweepHitDone = true;
  const hits = sweepRadialHits({
    playerPos: player.pos,
    yaw: player.yaw,
    targets: agentTargets(agents),
  });
  for (const hit of hits) {
    applyHitToAgent(agents, hit);
    sinks.onPlayerHitLanded(hit);
  }
}

function updateLunge(sim: Simulation, dt: number): void {
  const { player, combat, lunge, world } = sim;
  if (
    sim.prevNeoPhase === 'windup' &&
    combat.phase === 'active' &&
    player.mode === 'ground' &&
    (combat.action === 'punch' || combat.action === 'kick')
  ) {
    planStrikeLunge(lunge, {
      pos: player.pos,
      yaw: player.yaw,
      attack: combat.action,
      comboStep: combat.comboStep,
      targets: agentTargets(sim.agents),
    });
  }
  if (player.mode !== 'ground' || combat.phase !== 'active') {
    cancelStrikeLunge(lunge);
  } else {
    stepStrikeLunge(lunge, player.pos, world, PLAYER.radius, dt);
  }
}

function handleAgentEvent(sim: Simulation, e: AgentEvent, sinks: SimulationSinks): void {
  const { player, combat, world } = sim;
  if (e.type === 'fire') {
    spawnProjectile(
      sim.projectiles,
      e.muzzle,
      e.dir,
      PROJECTILE.speed,
      AGENT.bulletDamage,
    );
    notifyCivilianHazard(sim.civilians, 'gunfire', e.muzzle);
  } else if (e.type === 'melee_strike' && sim.life === 'alive') {
    const result = evaluateIncomingHit(combat, e.hit, sim.playerForward);
    if (result.outcome === 'parried') {
      applyParryToAgent(sim.agents, e.agentId);
    } else if (
      result.outcome === 'blocked' &&
      (player.mode === 'ground' || player.mode === 'air')
    ) {
      player.pos.x += e.hit.dir.x * AGENT.guardPushbackDist;
      player.pos.z += e.hit.dir.z * AGENT.guardPushbackDist;
      resolveCollisions(world, player.pos, PLAYER.radius);
    }
    sinks.onIncomingResolved(e.hit, result, e.hit.origin.clone());
  }
  sinks.onAgentEvent(e);
}

export function resetSimulation(sim: Simulation): void {
  copyPlayerState(sim.player, createPlayerState());
  copyPlayerState(sim.previous, createPlayerState());
  Object.assign(sim.combat, createCombatState());
  for (const slot of sim.projectiles.slots) {
    slot.state = 'dead';
  }
  sim.projectiles.wasFreezing = false;
  Object.assign(sim.timeScale, createTimeScale());

  for (const c of sim.civilians.agents) {
    if (c.state === 'claimed') {
      releaseCivilian(sim.civilians, c.id, sim.world, sim.player.pos);
    }
  }
  updateForward(sim.player, sim.playerForward);
  resetAgentSystem(
    sim.agents,
    sim.world,
    sim.civilians,
    sim.player.pos,
    sim.playerForward,
  );
  sim.agents.defeatedCount = 0;

  sim.life = 'alive';
  sim.dyingTimer = 0;
  sim.lastMove = { x: 0, z: 0 };
  sim.stoppingBullets = false;
  sim.neoAttackSerial = 0;
  cancelStrikeLunge(sim.lunge);
  sim.prevNeoPhase = 'none';
}

export function dyingProgress(sim: Simulation): number {
  if (sim.life === 'alive') return 0;
  if (sim.life === 'dead') return 1;
  return Math.min(1, Math.max(0, 1 - sim.dyingTimer / DEATH.dyingSec));
}
