import { Vector3 } from 'three';
import { raycastWorld } from '../collision';
import { createCombatState, type HitEvent } from '../combat';
import { AGENT } from '../config';
import { planLeap as planLeapImpl } from './agent-leap';
import {
  aimDir,
  clearCombat,
  collide,
  eye,
  faceYaw,
  fwd,
  hDist,
  neoChest,
  startStrike,
  stepKnockback,
  stepLeap,
  stepMelee,
  tryDodge,
  verticalPass,
} from './agent-motion';
import type { AgentAiContext, AgentEvent, AgentState } from './agent-types';

export type { LeapPlan } from './agent-leap';
export type {
  AgentAiContext,
  AgentAiState,
  AgentEvent,
  AgentState,
  NeoSnapshot,
} from './agent-types';
export const planLeap = planLeapImpl;

export function isTargetable(a: AgentState): boolean {
  return a.state !== 'defeated' && a.state !== 'morphing';
}

export function createAgentState(id: string, pos: Vector3, yaw: number): AgentState {
  return {
    id,
    state: 'pursue',
    stateTimer: 0,
    pos: pos.clone(),
    vel: new Vector3(),
    yaw,
    health: AGENT.maxHealth,
    grounded: true,
    comboRemaining: 0,
    pose: createCombatState(),
    aiming: false,
    fireCooldown: 0,
    burstRemaining: 0,
    burstTimer: 0,
    dodgeCooldown: 0,
    dodgeDir: new Vector3(),
    lastDodgeRollSerial: -1,
    leapReplanTimer: 0,
    lostTimer: 0,
    claimedCivilianId: null,
  };
}

export function applyHitToAgentState(a: AgentState, hit: HitEvent): void {
  if (!isTargetable(a)) return;
  a.health = Math.max(0, a.health - hit.damage);
  a.vel.x = hit.knockback.x * AGENT.knockbackScale;
  a.vel.z = hit.knockback.z * AGENT.knockbackScale;
  a.vel.y =
    hit.attack === 'kick'
      ? AGENT.kickLaunchUp
      : hit.attack === 'finisher'
        ? AGENT.finisherLaunchUp
        : Math.max(a.vel.y, 1.5);
  clearCombat(a);
  a.state = 'knockback';
  a.grounded = false;
}

export function applyParryToAgentState(a: AgentState): void {
  if (a.state !== 'melee_combo') return;
  a.state = 'staggered';
  a.stateTimer = AGENT.staggerSec;
  a.comboRemaining = 0;
  a.pose.phase = 'none';
  a.pose.phaseTime = 0;
  a.pose.phaseDuration = 0;
  a.aiming = false;
}

export function applyImpactToAgentState(
  a: AgentState,
  origin: Vector3,
  strength: number,
): void {
  if (!isTargetable(a)) return;
  const r = hDist(a.pos, origin);
  if (r > AGENT.impactRadius) return;
  const dx = r < 1e-3 ? Math.sin(a.yaw) : (a.pos.x - origin.x) / r;
  const dz = r < 1e-3 ? Math.cos(a.yaw) : (a.pos.z - origin.z) / r;
  const speed = AGENT.impactPush * strength * (1 - r / AGENT.impactRadius);
  a.vel.set(dx * speed, AGENT.impactLaunchUp, dz * speed);
  clearCombat(a);
  a.state = 'knockback';
  a.grounded = false;
}

export function updateAgentAi(
  a: AgentState,
  ctx: AgentAiContext,
  dt: number,
  emit: (e: AgentEvent) => void,
): void {
  if (dt <= 0 || a.state === 'defeated' || a.state === 'morphing') return;

  a.fireCooldown = Math.max(0, a.fireCooldown - dt);
  a.dodgeCooldown = Math.max(0, a.dodgeCooldown - dt);
  a.leapReplanTimer = Math.max(0, a.leapReplanTimer - dt);

  if (tryDodge(a, ctx, emit)) {
    verticalPass(a, ctx.world, dt);
    collide(a, ctx.world);
    return;
  }

  const { neo, world, rng } = ctx;
  const d = hDist(a.pos, neo.pos);
  const dy = neo.pos.y - a.pos.y;
  const los = raycastWorld(world, eye(a.pos), neoChest(neo.pos), 0) === null;

  switch (a.state) {
    case 'patrol':
      if (d <= AGENT.detectRange) a.state = 'pursue';
      else {
        const f = fwd(a.yaw);
        a.vel.set(f.x * AGENT.patrolSpeed, a.vel.y, f.z * AGENT.patrolSpeed);
        a.pos.x += a.vel.x * dt;
        a.pos.z += a.vel.z * dt;
      }
      break;
    case 'pursue': {
      if (d <= AGENT.meleeEngageRange && Math.abs(dy) < 1.2) {
        a.state = 'melee_combo';
        a.comboRemaining =
          AGENT.meleeComboMin +
          Math.floor(rng() * (AGENT.meleeComboMax - AGENT.meleeComboMin + 1));
        startStrike(a, neo, emit);
        break;
      }
      if (
        neo.mode === 'ground' &&
        neo.roofHeight - a.pos.y >= AGENT.leapTriggerRise &&
        a.grounded &&
        a.leapReplanTimer === 0
      ) {
        const plan = planLeapImpl(world, a.pos, neo.pos, neo.roofHeight + 0.5);
        if (plan) {
          a.state = 'leap';
          a.vel.copy(plan.vel);
          a.grounded = false;
          emit({ type: 'leap', agentId: a.id, pos: a.pos.clone() });
          break;
        }
        a.leapReplanTimer = AGENT.leapReplanSec;
      }
      if (
        ctx.gunsEnabled &&
        d >= AGENT.rangedMinDist &&
        d <= AGENT.rangedMaxDist &&
        a.fireCooldown === 0 &&
        los
      ) {
        a.state = 'ranged_fire';
        a.aiming = true;
        a.stateTimer = AGENT.drawSec + AGENT.fireHoldSec;
        a.yaw = faceYaw(a.pos, neo.pos);
        break;
      }
      a.yaw = faceYaw(a.pos, neo.pos);
      const rise = neo.roofHeight - a.pos.y;
      if ((neo.mode !== 'ground' && dy > 1.5) || rise > AGENT.leapMaxRise) {
        a.vel.x = 0;
        a.vel.z = 0;
      } else {
        const speed = d > AGENT.sprintMinDist ? AGENT.sprintSpeed : AGENT.closeSpeed;
        const f = fwd(a.yaw);
        a.vel.x = f.x * speed;
        a.vel.z = f.z * speed;
        a.pos.x += a.vel.x * dt;
        a.pos.z += a.vel.z * dt;
      }
      break;
    }
    case 'leap':
      stepLeap(a, world, dt);
      break;
    case 'ranged_fire': {
      if (!ctx.gunsEnabled) {
        a.aiming = false;
        a.state = 'pursue';
        a.stateTimer = 0;
        break;
      }
      a.yaw = faceYaw(a.pos, neo.pos);
      a.stateTimer -= dt;
      if (a.fireCooldown === 0 && a.stateTimer <= AGENT.fireHoldSec) {
        const f = fwd(a.yaw);
        const muzzle = new Vector3(
          a.pos.x + f.x * 0.45,
          a.pos.y + 1.45,
          a.pos.z + f.z * 0.45,
        );
        emit({ type: 'fire', agentId: a.id, muzzle, dir: aimDir(muzzle, neo.pos, rng) });
        a.fireCooldown =
          AGENT.fireIntervalSec + (rng() * 2 - 1) * AGENT.fireIntervalJitterSec;
      }
      if (a.stateTimer <= 0) {
        a.aiming = false;
        a.state = 'pursue';
      }
      break;
    }
    case 'melee_combo':
      stepMelee(a, ctx, dt, emit);
      break;
    case 'dodge': {
      a.pos.x += a.vel.x * dt;
      a.pos.z += a.vel.z * dt;
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        a.vel.x = 0;
        a.vel.z = 0;
        a.state = 'pursue';
      }
      break;
    }
    case 'staggered':
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        a.state = 'recover';
        a.stateTimer = AGENT.recoverSec;
      }
      break;
    case 'knockback':
      stepKnockback(a, world, dt, emit);
      break;
    case 'downed':
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        a.state = 'recover';
        a.stateTimer = AGENT.recoverSec;
        emit({ type: 'kip_up', agentId: a.id, pos: a.pos.clone() });
      }
      break;
    case 'recover':
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) a.state = 'pursue';
      break;
    default:
      break;
  }

  verticalPass(a, world, dt);
  collide(a, world);
}
