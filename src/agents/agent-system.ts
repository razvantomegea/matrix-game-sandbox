import { Vector3 } from 'three';
import {
  type CivilianSystem,
  claimNearestCivilian,
  releaseCivilian,
} from '../characters/civilians';
import { mulberry32 } from '../city-layout';
import type { World } from '../collision';
import type { HitEvent, MeleeTarget } from '../combat';
import { AGENT, PLAYER, PROJECTILE } from '../config';
import {
  type AgentEvent,
  type AgentState,
  applyHitToAgentState,
  applyImpactToAgentState,
  applyParryToAgentState,
  createAgentState,
  isTargetable,
  type NeoSnapshot,
  updateAgentAi,
} from './agent-ai';
import { pickStreetSpawn } from './agent-spawn';

export { pickStreetSpawn } from './agent-spawn';

export interface AgentSystem {
  agents: AgentState[];
  defeatedCount: number;
  rng: () => number;
  respawnTimers: number[];
}

export interface AgentStepContext {
  world: World;
  neo: NeoSnapshot;
  civilians: CivilianSystem;
  emit: (e: AgentEvent) => void;
  gunsEnabled?: boolean;
}

const BURST_BLOCKED = new Set(['staggered', 'knockback', 'downed', 'recover']);

export function threatAngle(neoYaw: number, neoPos: Vector3, source: Vector3): number {
  const toX = source.x - neoPos.x;
  const toZ = source.z - neoPos.z;
  const fx = -Math.sin(neoYaw);
  const fz = -Math.cos(neoYaw);
  let rel = Math.atan2(fx * toZ - fz * toX, fx * toX + fz * toZ);
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel <= -Math.PI) rel += Math.PI * 2;
  return rel;
}

export function createAgentSystem(
  world: World,
  seed: number,
  neoPos: Vector3,
  neoForward: Vector3,
  count: number = AGENT.count,
): AgentSystem {
  const rng = mulberry32(seed ^ 0xa6e17);
  const agents: AgentState[] = [];
  const respawnTimers: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const pos = pickStreetSpawn(world, neoPos, neoForward, rng);
    const yaw = Math.atan2(-(neoPos.x - pos.x), -(neoPos.z - pos.z));
    agents.push(createAgentState(`agent-${i}`, pos, yaw));
    respawnTimers.push(0);
  }
  return { agents, defeatedCount: 0, rng, respawnTimers };
}

export function abortAgentGuns(sys: AgentSystem): void {
  for (const a of sys.agents) {
    if (!isTargetable(a)) continue;
    a.aiming = false;
    a.burstRemaining = 0;
    a.burstTimer = 0;
    if (a.state === 'ranged_fire') {
      a.state = 'pursue';
      a.stateTimer = 0;
    }
  }
}

export function agentTargets(sys: AgentSystem): MeleeTarget[] {
  const out: MeleeTarget[] = [];
  for (const a of sys.agents) {
    if (!isTargetable(a)) continue;
    out.push({
      id: a.id,
      pos: a.pos,
      radius: AGENT.radius,
      height: AGENT.height,
    });
  }
  return out;
}

export function activeAgentCount(sys: AgentSystem): number {
  let n = 0;
  for (const a of sys.agents) if (isTargetable(a)) n += 1;
  return n;
}

function findAgent(sys: AgentSystem, id: string): AgentState | undefined {
  return sys.agents.find((a) => a.id === id);
}

export function applyHitToAgent(sys: AgentSystem, hit: HitEvent): void {
  const a = findAgent(sys, hit.targetId);
  if (!a) return;
  applyHitToAgentState(a, hit);
  a.burstRemaining = 0;
}

export function applyParryToAgent(sys: AgentSystem, agentId: string): void {
  const a = findAgent(sys, agentId);
  if (!a) return;
  applyParryToAgentState(a);
  a.burstRemaining = 0;
}

export function applyImpactToAgents(
  sys: AgentSystem,
  origin: Vector3,
  strength: number,
): void {
  for (const a of sys.agents) {
    applyImpactToAgentState(a, origin, strength);
    if (a.state === 'knockback') a.burstRemaining = 0;
  }
}

export function triggerDebugBurst(sys: AgentSystem, neoPos: Vector3): void {
  let best: AgentState | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const a of sys.agents) {
    if (!isTargetable(a)) continue;
    const d = Math.hypot(a.pos.x - neoPos.x, a.pos.z - neoPos.z);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  if (!best) return;
  best.burstRemaining = PROJECTILE.burstCount;
  best.burstTimer = 0;
}

function resetSlot(
  a: AgentState,
  pos: Vector3,
  yaw: number,
  civilianId: string | null,
): void {
  a.pos.copy(pos);
  a.vel.set(0, 0, 0);
  a.yaw = yaw;
  a.health = AGENT.maxHealth;
  a.grounded = true;
  a.comboRemaining = 0;
  a.aiming = false;
  a.fireCooldown = 0;
  a.burstRemaining = 0;
  a.burstTimer = 0;
  a.dodgeCooldown = 0;
  a.leapReplanTimer = 0;
  a.lostTimer = 0;
  a.pose.phase = 'none';
  a.pose.action = 'idle';
  a.claimedCivilianId = civilianId;
  a.state = 'morphing';
  a.stateTimer = AGENT.morphSec;
}

function beginReplace(
  sys: AgentSystem,
  index: number,
  ctx: AgentStepContext,
  tallyDefeat: boolean,
): void {
  const a = sys.agents[index];
  if (!a) return;
  if (a.claimedCivilianId) {
    releaseCivilian(ctx.civilians, a.claimedCivilianId, ctx.world, ctx.neo.pos);
    a.claimedCivilianId = null;
  }
  if (tallyDefeat) sys.defeatedCount += 1;

  const claimed = claimNearestCivilian(ctx.civilians, ctx.neo.pos, AGENT.takeoverRadius);
  if (claimed) {
    resetSlot(a, claimed.pos, claimed.yaw, claimed.id);
    ctx.emit({
      type: 'morph_start',
      agentId: a.id,
      pos: a.pos.clone(),
      civilianId: claimed.id,
    });
  } else {
    const pos = pickStreetSpawn(ctx.world, ctx.neo.pos, ctx.neo.forward, sys.rng);
    const yaw = Math.atan2(-(ctx.neo.pos.x - pos.x), -(ctx.neo.pos.z - pos.z));
    resetSlot(a, pos, yaw, null);
    ctx.emit({
      type: 'morph_start',
      agentId: a.id,
      pos: a.pos.clone(),
      civilianId: null,
    });
  }
  sys.respawnTimers[index] = 0;
}

export function updateAgents(
  sys: AgentSystem,
  ctx: AgentStepContext,
  worldDt: number,
): void {
  if (worldDt <= 0) return;

  for (let i = 0; i < sys.agents.length; i += 1) {
    const a = sys.agents[i];
    if (!a) continue;

    if (a.state === 'morphing') {
      a.stateTimer -= worldDt;
      if (a.stateTimer <= 0) {
        a.health = AGENT.maxHealth;
        a.state = 'pursue';
        a.stateTimer = 0;
      }
      continue;
    }

    if (a.state === 'defeated') {
      const timer = sys.respawnTimers[i] ?? 0;
      if (timer > 0) {
        sys.respawnTimers[i] = timer - worldDt;
        if ((sys.respawnTimers[i] ?? 0) <= 0) {
          beginReplace(sys, i, ctx, false);
        }
      }
      continue;
    }

    const wrappedEmit = (e: AgentEvent) => {
      if (e.type === 'defeated') {
        a.burstRemaining = 0;
        sys.defeatedCount += 1;
        sys.respawnTimers[i] = AGENT.respawnDelaySec;
        if (a.claimedCivilianId) {
          releaseCivilian(ctx.civilians, a.claimedCivilianId, ctx.world, ctx.neo.pos);
          a.claimedCivilianId = null;
        }
      }
      ctx.emit(e);
    };

    updateAgentAi(
      a,
      {
        world: ctx.world,
        neo: ctx.neo,
        rng: sys.rng,
        gunsEnabled: ctx.gunsEnabled ?? true,
      },
      worldDt,
      wrappedEmit,
    );

    if (a.burstRemaining > 0 && isTargetable(a) && !BURST_BLOCKED.has(a.state)) {
      a.burstTimer -= worldDt;
      while (a.burstRemaining > 0 && a.burstTimer <= 0) {
        const muzzle = new Vector3(
          a.pos.x - Math.sin(a.yaw) * 0.45,
          a.pos.y + 1.45,
          a.pos.z - Math.cos(a.yaw) * 0.45,
        );
        const chest = new Vector3(
          ctx.neo.pos.x,
          ctx.neo.pos.y + PLAYER.eyeHeight * 0.82,
          ctx.neo.pos.z,
        );
        const dir = chest.clone().sub(muzzle);
        if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
        else dir.normalize();
        ctx.emit({ type: 'fire', agentId: a.id, muzzle, dir });
        a.burstRemaining -= 1;
        a.burstTimer += PROJECTILE.burstIntervalSec;
      }
    }

    const d = Math.hypot(a.pos.x - ctx.neo.pos.x, a.pos.z - ctx.neo.pos.z);
    const lostStates = new Set(['pursue', 'ranged_fire', 'leap', 'patrol']);
    if (d > AGENT.lostDistance && lostStates.has(a.state)) {
      a.lostTimer += worldDt;
      if (a.lostTimer >= AGENT.lostSec) {
        beginReplace(sys, i, ctx, false);
      }
    } else {
      a.lostTimer = 0;
    }
  }
}

export function resetAgentSystem(
  sys: AgentSystem,
  world: World,
  civilians: CivilianSystem,
  neoPos: Vector3,
  neoForward: Vector3,
): void {
  for (const a of sys.agents) {
    if (a.claimedCivilianId) {
      releaseCivilian(civilians, a.claimedCivilianId, world, neoPos);
      a.claimedCivilianId = null;
    }
  }
  const count = sys.agents.length;
  for (let i = 0; i < count; i += 1) {
    const a = sys.agents[i];
    if (!a) continue;
    const pos = pickStreetSpawn(world, neoPos, neoForward, sys.rng);
    const yaw = Math.atan2(-(neoPos.x - pos.x), -(neoPos.z - pos.z));
    a.pos.copy(pos);
    a.vel.set(0, 0, 0);
    a.yaw = yaw;
    a.health = AGENT.maxHealth;
    a.grounded = true;
    a.state = 'pursue';
    a.stateTimer = 0;
    a.comboRemaining = 0;
    a.aiming = false;
    a.fireCooldown = 0;
    a.burstRemaining = 0;
    a.burstTimer = 0;
    a.dodgeCooldown = 0;
    a.lastDodgeRollSerial = -1;
    a.leapReplanTimer = 0;
    a.lostTimer = 0;
    a.claimedCivilianId = null;
    a.pose.phase = 'none';
    a.pose.action = 'idle';
    a.id = `agent-${i}`;
    sys.respawnTimers[i] = 0;
  }
  sys.defeatedCount = 0;
}
