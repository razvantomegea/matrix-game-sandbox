import { Vector3 } from 'three';
import {
  detectWallSlam,
  groundHeightAt,
  raycastWorld,
  resolveCollisions,
  type World,
} from '../collision';
import { AGENT, COMBAT, PLAYER } from '../config';
import type {
  AgentAiContext,
  AgentAiState,
  AgentEvent,
  AgentState,
  NeoSnapshot,
} from './agent-types';

const LOCKED: ReadonlySet<AgentAiState> = new Set([
  'staggered',
  'knockback',
  'downed',
  'recover',
  'defeated',
  'morphing',
  'leap',
  'dodge',
]);

const VERTICAL = new Set([
  'patrol',
  'pursue',
  'ranged_fire',
  'melee_combo',
  'dodge',
  'staggered',
  'downed',
  'recover',
]);

export function hDist(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
export function faceYaw(from: Vector3, to: Vector3): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}
export function fwd(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}
export function eye(p: Vector3): Vector3 {
  return new Vector3(p.x, p.y + 1.6, p.z);
}
export function neoChest(p: Vector3): Vector3 {
  return new Vector3(p.x, p.y + PLAYER.eyeHeight * 0.82, p.z);
}

export function clearCombat(a: AgentState): void {
  a.aiming = false;
  a.comboRemaining = 0;
  a.pose.action = 'idle';
  a.pose.phase = 'none';
  a.pose.phaseTime = 0;
  a.pose.phaseDuration = 0;
}

export function startStrike(
  a: AgentState,
  neo: NeoSnapshot,
  emit: (e: AgentEvent) => void,
): void {
  a.yaw = faceYaw(a.pos, neo.pos);
  a.pose.action = 'punch';
  a.pose.comboStep = (a.pose.comboStep % 4) + 1;
  a.pose.phase = 'windup';
  a.pose.phaseTime = 0;
  a.pose.phaseDuration = AGENT.meleeWindupSec;
  emit({ type: 'telegraph', agentId: a.id, pos: a.pos.clone() });
}

function land(world: World, pos: Vector3, vel: Vector3, prevY: number): boolean {
  const g = groundHeightAt(world, pos.x, pos.z, pos.y, prevY);
  if (vel.y <= 0 && pos.y <= g) {
    pos.y = g;
    vel.y = 0;
    return true;
  }
  return false;
}

export function verticalPass(a: AgentState, world: World, dt: number): void {
  if (!VERTICAL.has(a.state)) return;
  const g = groundHeightAt(world, a.pos.x, a.pos.z, a.pos.y);
  if (a.pos.y > g + 0.05) {
    a.grounded = false;
    const prevY = a.pos.y;
    a.vel.y -= PLAYER.gravity * dt;
    a.pos.y += a.vel.y * dt;
    if (land(world, a.pos, a.vel, prevY)) a.grounded = true;
  } else if (a.grounded) {
    a.pos.y = g;
    a.vel.y = 0;
  }
}

export function collide(a: AgentState, world: World): void {
  if (a.state === 'defeated' || a.state === 'morphing') return;
  if (a.state === 'leap' || a.state === 'knockback') return;
  resolveCollisions(world, a.pos, AGENT.radius);
}

export function tryDodge(
  a: AgentState,
  ctx: AgentAiContext,
  emit: (e: AgentEvent) => void,
): boolean {
  if (LOCKED.has(a.state)) return false;
  const { neo, world, rng } = ctx;
  if (neo.attackPhase !== 'windup' || neo.attackSerial === a.lastDodgeRollSerial) {
    return false;
  }
  if (hDist(a.pos, neo.pos) > COMBAT.kickRange + 1 || a.dodgeCooldown > 0) return false;
  const toAx = a.pos.x - neo.pos.x;
  const toAz = a.pos.z - neo.pos.z;
  const toLen = Math.hypot(toAx, toAz);
  const fLen = Math.hypot(neo.forward.x, neo.forward.z);
  if (toLen < 1e-6 || fLen < 1e-6) return false;
  const dot =
    (neo.forward.x / fLen) * (toAx / toLen) + (neo.forward.z / fLen) * (toAz / toLen);
  if (dot < COMBAT.meleeCosHalfAngle) return false;

  a.lastDodgeRollSerial = neo.attackSerial;
  if (rng() >= AGENT.dodgeChance) return false;

  const px = -neo.forward.z / fLen;
  const pz = neo.forward.x / fLen;
  const chest = new Vector3(a.pos.x, a.pos.y + 1.4, a.pos.z);
  const dist = AGENT.dodgeDistance;
  const plusClear =
    raycastWorld(
      world,
      chest,
      new Vector3(chest.x + px * dist, chest.y, chest.z + pz * dist),
      AGENT.radius,
    ) === null;
  const minusClear =
    raycastWorld(
      world,
      chest,
      new Vector3(chest.x - px * dist, chest.y, chest.z - pz * dist),
      AGENT.radius,
    ) === null;
  if (!plusClear && !minusClear) return false;
  const s = plusClear ? 1 : -1;
  a.dodgeDir.set(px * s, 0, pz * s);
  clearCombat(a);
  const spd = AGENT.dodgeDistance / AGENT.dodgeSec;
  a.vel.set(a.dodgeDir.x * spd, 0, a.dodgeDir.z * spd);
  a.state = 'dodge';
  a.stateTimer = AGENT.dodgeSec;
  a.dodgeCooldown = AGENT.dodgeCooldownSec;
  emit({ type: 'dodge', agentId: a.id, pos: a.pos.clone() });
  return true;
}

export function stepKnockback(
  a: AgentState,
  world: World,
  dt: number,
  emit: (e: AgentEvent) => void,
): void {
  a.grounded = a.pos.y <= groundHeightAt(world, a.pos.x, a.pos.z, a.pos.y) + 0.05;
  if (!(a.grounded && a.vel.y <= 0)) a.vel.y -= PLAYER.gravity * dt;
  if (a.grounded) {
    const drag = Math.max(0, 1 - AGENT.groundDrag * dt);
    a.vel.x *= drag;
    a.vel.z *= drag;
  }
  const prevY = a.pos.y;
  a.pos.addScaledVector(a.vel, dt);
  a.grounded = land(world, a.pos, a.vel, prevY) || (a.grounded && a.vel.y <= 0);

  const pre = a.pos.clone();
  resolveCollisions(world, a.pos, AGENT.radius);
  const slam = detectWallSlam(pre, a.pos, a.vel, AGENT.slamSpeed);
  if (slam) {
    emit({
      type: 'wall_slam',
      agentId: a.id,
      pos: a.pos.clone(),
      normal: slam.normal,
      speed: slam.speed,
    });
    a.health = Math.max(0, a.health - AGENT.slamDamage);
    a.vel.x = 0;
    a.vel.z = 0;
  }

  if (a.grounded && Math.hypot(a.vel.x, a.vel.z) < 0.5) {
    if (a.health <= 0) {
      a.state = 'defeated';
      emit({ type: 'defeated', agentId: a.id, pos: a.pos.clone() });
    } else {
      a.state = 'downed';
      a.stateTimer = AGENT.downedSec;
      emit({ type: 'downed', agentId: a.id, pos: a.pos.clone() });
    }
  }
}

export function stepLeap(a: AgentState, world: World, dt: number): void {
  a.vel.y -= PLAYER.gravity * dt;
  const prevY = a.pos.y;
  a.pos.addScaledVector(a.vel, dt);
  const landed = land(world, a.pos, a.vel, prevY);
  const pre = a.pos.clone();
  resolveCollisions(world, a.pos, AGENT.radius);
  const px = a.pos.x - pre.x;
  const pz = a.pos.z - pre.z;
  const plen = Math.hypot(px, pz);
  if (plen > 1e-4) {
    const nx = px / plen;
    const nz = pz / plen;
    const into = a.vel.x * nx + a.vel.z * nz;
    if (into < 0) {
      a.vel.x -= into * nx;
      a.vel.z -= into * nz;
    }
  }
  if (!landed) return;
  a.pos.y = groundHeightAt(world, a.pos.x, a.pos.z, a.pos.y);
  a.vel.set(0, 0, 0);
  a.grounded = true;
  a.state = 'pursue';
}

export function stepMelee(
  a: AgentState,
  ctx: AgentAiContext,
  dt: number,
  emit: (e: AgentEvent) => void,
): void {
  const { neo } = ctx;
  a.pose.phaseTime += dt;
  if (a.pose.phaseTime < a.pose.phaseDuration) return;

  if (a.pose.phase === 'windup') {
    a.pose.phase = 'active';
    a.pose.phaseTime = 0;
    a.pose.phaseDuration = AGENT.meleeActiveSec;
    const d = hDist(a.pos, neo.pos);
    const f = fwd(a.yaw);
    const toX = neo.pos.x - a.pos.x;
    const toZ = neo.pos.z - a.pos.z;
    const toLen = Math.hypot(toX, toZ);
    const cone = toLen > 1e-6 ? (f.x * toX + f.z * toZ) / toLen : 0;
    if (d <= AGENT.meleeReach && cone >= AGENT.meleeCosHalfAngle) {
      emit({
        type: 'melee_strike',
        agentId: a.id,
        hit: {
          kind: 'melee',
          damage: AGENT.meleeDamage,
          origin: new Vector3(a.pos.x, a.pos.y + 1.4, a.pos.z),
          dir:
            toLen > 1e-6
              ? new Vector3(toX / toLen, 0, toZ / toLen)
              : new Vector3(f.x, 0, f.z),
        },
      });
    }
    return;
  }
  if (a.pose.phase === 'active') {
    a.pose.phase = 'recovery';
    a.pose.phaseTime = 0;
    a.pose.phaseDuration = AGENT.meleeRecoverySec;
    return;
  }
  if (a.pose.phase === 'recovery') {
    a.comboRemaining -= 1;
    const d = hDist(a.pos, neo.pos);
    if (
      a.comboRemaining > 0 &&
      d <= AGENT.meleeEngageRange &&
      Math.abs(neo.pos.y - a.pos.y) < 1.2
    ) {
      startStrike(a, neo, emit);
    } else {
      a.state = 'pursue';
      clearCombat(a);
    }
  }
}

export function aimDir(muzzle: Vector3, target: Vector3, rng: () => number): Vector3 {
  const dir = neoChest(target).sub(muzzle);
  if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
  else dir.normalize();
  const yawJ = (rng() * 2 - 1) * AGENT.aimSpread;
  const pitchJ = (rng() * 2 - 1) * AGENT.aimSpread;
  const cy = Math.cos(yawJ);
  const sy = Math.sin(yawJ);
  const x = dir.x * cy + dir.z * sy;
  const z = -dir.x * sy + dir.z * cy;
  dir.x = x;
  dir.z = z;
  const cp = Math.cos(pitchJ);
  const sp = Math.sin(pitchJ);
  const hLen = Math.hypot(dir.x, dir.z) || 1;
  const y = dir.y * cp - hLen * sp;
  const hz = hLen * cp + dir.y * sp;
  dir.set((dir.x / hLen) * hz, y, (dir.z / hLen) * hz);
  return dir.normalize();
}
