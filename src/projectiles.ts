import { Vector3 } from 'three';
import { raycastWorld, type World } from './collision';
import type { IncomingHit } from './combat';
import { COMBAT, PLAYER, PROJECTILE } from './config';

export type ProjectileState = 'flying' | 'frozen' | 'falling' | 'dead';

export interface ProjectileSlot {
  state: ProjectileState;
  origin: Vector3;
  pos: Vector3;
  prevPos: Vector3;
  anchorPos: Vector3;
  vel: Vector3;
  dir: Vector3;
  age: number;
  rippleAcc: number;
  jitterPhase: number;
  whizzed: boolean;
  damage: number;
}

export interface ProjectileSystem {
  slots: ProjectileSlot[];
  wasFreezing: boolean;
}

export interface ProjectileUpdateOptions {
  worldDt: number;
  realDt: number;
  world: World;
  playerPos: Vector3;
  playerForward: Vector3;
  playerHeight?: number;
  freezeActive: boolean;
  onPlayerHit?: (hit: IncomingHit, hitPos: Vector3) => void;
  onWorldImpact?: (pos: Vector3, dir: Vector3) => void;
  onRipple?: (pos: Vector3, dir: Vector3) => void;
  onWhiz?: (pos: Vector3) => void;
  onDropFrozen?: (count: number) => void;
}

export function canStopBullets(
  stopBulletsHeld: boolean,
  bulletTimeActive: boolean,
): boolean {
  return stopBulletsHeld && bulletTimeActive;
}

export function createProjectileSystem(): ProjectileSystem {
  const slots: ProjectileSlot[] = [];
  for (let i = 0; i < PROJECTILE.maxCount; i += 1) {
    slots.push({
      state: 'dead',
      origin: new Vector3(),
      pos: new Vector3(),
      prevPos: new Vector3(),
      anchorPos: new Vector3(),
      vel: new Vector3(),
      dir: new Vector3(0, 0, -1),
      age: 0,
      rippleAcc: 0,
      jitterPhase: (i + 1) * 1.618,
      whizzed: false,
      damage: COMBAT.bulletDamage,
    });
  }
  return { slots, wasFreezing: false };
}

export function activeProjectileCount(sys: ProjectileSystem): number {
  let count = 0;
  for (const s of sys.slots) {
    if (s.state !== 'dead') {
      count += 1;
    }
  }
  return count;
}

export function frozenProjectileCount(sys: ProjectileSystem): number {
  let count = 0;
  for (const s of sys.slots) {
    if (s.state === 'frozen') {
      count += 1;
    }
  }
  return count;
}

export function spawnProjectile(
  sys: ProjectileSystem,
  origin: Vector3,
  direction: Vector3,
  speed: number = PROJECTILE.speed,
  damage: number = COMBAT.bulletDamage,
): ProjectileSlot {
  let chosen = sys.slots[0];
  if (!chosen) {
    throw new Error('Projectile pool is empty');
  }
  let oldestAge = -1;

  for (const slot of sys.slots) {
    if (slot.state === 'dead') {
      chosen = slot;
      oldestAge = Number.POSITIVE_INFINITY;
      break;
    }
    if (slot.age > oldestAge) {
      oldestAge = slot.age;
      chosen = slot;
    }
  }

  chosen.state = 'flying';
  chosen.origin.copy(origin);
  chosen.pos.copy(origin);
  chosen.prevPos.copy(origin);
  chosen.anchorPos.copy(origin);
  chosen.dir.copy(direction).normalize();
  chosen.vel.copy(chosen.dir).multiplyScalar(speed);
  chosen.age = 0;
  chosen.rippleAcc = 0;
  chosen.whizzed = false;
  chosen.damage = damage;
  return chosen;
}

function segmentPlayerHitT(
  from: Vector3,
  to: Vector3,
  playerPos: Vector3,
  radius: number,
  height: number,
): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const fx = from.x - playerPos.x;
  const fy = from.y - playerPos.y;
  const fz = from.z - playerPos.z;
  let enterT = 0;
  let exitT = 1;

  const lenSq = dx * dx + dz * dz;
  const outsideSq = fx * fx + fz * fz - radius * radius;
  if (lenSq > 1e-8) {
    const closestT = -(fx * dx + fz * dz) / lenSq;
    const halfChordSq = closestT * closestT - outsideSq / lenSq;
    if (halfChordSq < 0) {
      return null;
    }
    const halfChord = Math.sqrt(halfChordSq);
    enterT = Math.max(enterT, closestT - halfChord);
    exitT = Math.min(exitT, closestT + halfChord);
  } else if (outsideSq > 0) {
    return null;
  }

  if (Math.abs(dy) > 1e-8) {
    const feetT = -fy / dy;
    const headT = (height - fy) / dy;
    enterT = Math.max(enterT, Math.min(feetT, headT));
    exitT = Math.min(exitT, Math.max(feetT, headT));
  } else if (fy < 0 || fy > height) {
    return null;
  }

  return enterT <= exitT ? enterT : null;
}

function isInsideFreezeCone(
  bulletPos: Vector3,
  playerPos: Vector3,
  playerForward: Vector3,
): boolean {
  const eyeY = playerPos.y + PLAYER.eyeHeight * 0.9;
  const dx = bulletPos.x - playerPos.x;
  const dy = bulletPos.y - eyeY;
  const dz = bulletPos.z - playerPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 1e-5) {
    return true;
  }
  if (dist > PROJECTILE.freezeRange) {
    return false;
  }
  const dot = (dx * playerForward.x + dy * playerForward.y + dz * playerForward.z) / dist;
  return dot >= PROJECTILE.freezeCosHalfAngle;
}

export function updateProjectiles(
  sys: ProjectileSystem,
  opts: ProjectileUpdateOptions,
): void {
  const { worldDt, realDt, world, playerPos, playerForward, freezeActive } = opts;

  if (!freezeActive && sys.wasFreezing) {
    let dropped = 0;
    for (const slot of sys.slots) {
      if (slot.state === 'frozen') {
        slot.state = 'falling';
        slot.pos.copy(slot.anchorPos);
        slot.prevPos.copy(slot.anchorPos);
        slot.vel.set(0, 0, 0);
        dropped += 1;
      }
    }
    if (dropped > 0) {
      opts.onDropFrozen?.(dropped);
    }
  }
  sys.wasFreezing = freezeActive;

  for (const slot of sys.slots) {
    if (slot.state === 'dead') {
      continue;
    }

    if (slot.state === 'frozen') {
      if (!freezeActive) {
        slot.state = 'falling';
        slot.pos.copy(slot.anchorPos);
        slot.prevPos.copy(slot.anchorPos);
        slot.vel.set(0, 0, 0);
      } else {
        slot.jitterPhase += Math.max(realDt, 0.004) * 55;
        const amp = PROJECTILE.freezeJitter * 0.55;
        slot.pos.set(
          slot.anchorPos.x + Math.sin(slot.jitterPhase * 1.7) * amp,
          slot.anchorPos.y + Math.cos(slot.jitterPhase * 2.3) * amp,
          slot.anchorPos.z + Math.sin(slot.jitterPhase * 1.1) * amp,
        );
        continue;
      }
    }

    if (slot.state === 'falling') {
      slot.prevPos.copy(slot.pos);
      slot.vel.y -= PLAYER.gravity * worldDt;
      slot.pos.addScaledVector(slot.vel, worldDt);
      slot.age += worldDt;

      const hitT = raycastWorld(world, slot.prevPos, slot.pos, 0)?.t ?? null;
      if (hitT !== null || slot.pos.y <= 0 || slot.age >= PROJECTILE.maxLifetimeSec) {
        slot.state = 'dead';
      }
      continue;
    }

    if (freezeActive && isInsideFreezeCone(slot.pos, playerPos, playerForward)) {
      slot.state = 'frozen';
      slot.anchorPos.copy(slot.pos);
      slot.vel.set(0, 0, 0);
      continue;
    }

    slot.prevPos.copy(slot.pos);
    slot.pos.addScaledVector(slot.vel, worldDt);
    slot.age += worldDt;

    if (freezeActive && isInsideFreezeCone(slot.pos, playerPos, playerForward)) {
      slot.state = 'frozen';
      slot.anchorPos.copy(slot.pos);
      slot.vel.set(0, 0, 0);
      continue;
    }

    slot.rippleAcc += worldDt;
    while (slot.rippleAcc >= PROJECTILE.rippleIntervalSec) {
      slot.rippleAcc -= PROJECTILE.rippleIntervalSec;
      opts.onRipple?.(slot.pos, slot.dir);
    }

    const worldT = raycastWorld(world, slot.prevPos, slot.pos, 0)?.t ?? null;
    const playerT = segmentPlayerHitT(
      slot.prevPos,
      slot.pos,
      playerPos,
      PROJECTILE.hitRadius,
      opts.playerHeight ?? PLAYER.bodyHeight,
    );

    if (playerT !== null && (worldT === null || playerT <= worldT)) {
      const hitPos = new Vector3().lerpVectors(slot.prevPos, slot.pos, playerT);
      slot.state = 'dead';
      opts.onPlayerHit?.(
        {
          kind: 'bullet',
          damage: slot.damage,
          origin: slot.origin.clone(),
          dir: slot.dir.clone(),
        },
        hitPos,
      );
      continue;
    }

    if (worldT !== null) {
      const impactPos = new Vector3().lerpVectors(slot.prevPos, slot.pos, worldT);
      slot.state = 'dead';
      opts.onWorldImpact?.(impactPos, slot.dir);
      continue;
    }

    if (!slot.whizzed) {
      const eyeY = playerPos.y + PLAYER.eyeHeight;
      const toEyeX = playerPos.x - slot.pos.x;
      const toEyeY = eyeY - slot.pos.y;
      const toEyeZ = playerPos.z - slot.pos.z;
      const distSq = toEyeX * toEyeX + toEyeY * toEyeY + toEyeZ * toEyeZ;
      const passed = toEyeX * slot.dir.x + toEyeY * slot.dir.y + toEyeZ * slot.dir.z <= 0;
      if (distSq <= 5.5 && passed) {
        slot.whizzed = true;
        opts.onWhiz?.(slot.pos);
      }
    }

    if (slot.age >= PROJECTILE.maxLifetimeSec) {
      slot.state = 'dead';
    }
  }
}
