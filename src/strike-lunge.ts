import { MathUtils, type Vector3 } from 'three';
import { resolveCollisions, type World } from './collision';
import type { MeleeTarget } from './combat';
import { COMBAT } from './config';

export interface StrikeLunge {
  dirX: number;
  dirZ: number;
  remaining: number;
  speed: number;
}

interface LungePlan {
  pos: Vector3;
  yaw: number;
  attack: 'punch' | 'kick';
  comboStep: number;
  targets: readonly MeleeTarget[];
}

export function createStrikeLunge(): StrikeLunge {
  return { dirX: 0, dirZ: 0, remaining: 0, speed: 0 };
}

function lungeMax(attack: 'punch' | 'kick', comboStep: number): number {
  if (attack === 'kick') return COMBAT.lungeMaxM.kick;
  if (comboStep === 3) return COMBAT.lungeMaxM.elbow;
  if (comboStep >= COMBAT.comboSteps) return COMBAT.lungeMaxM.finisher;
  return COMBAT.lungeMaxM.punch;
}

export function planStrikeLunge(l: StrikeLunge, o: LungePlan): void {
  const facingX = -Math.sin(o.yaw);
  const facingZ = -Math.cos(o.yaw);
  const range = o.attack === 'kick' ? COMBAT.kickRange : COMBAT.meleeRange;
  const max = lungeMax(o.attack, o.comboStep);
  let best = Number.POSITIVE_INFINITY;
  l.dirX = facingX;
  l.dirZ = facingZ;
  l.remaining = 0.5 * max;

  for (const target of o.targets) {
    const dx = target.pos.x - o.pos.x;
    const dz = target.pos.z - o.pos.z;
    const dist = Math.hypot(dx, dz);
    const surface = dist - target.radius;
    const cos = dist > 1e-5 ? (dx * facingX + dz * facingZ) / dist : 1;
    if (surface > range || surface >= best || cos < COMBAT.meleeCosHalfAngle) continue;
    best = surface;
    l.dirX = dist > 1e-5 ? dx / dist : facingX;
    l.dirZ = dist > 1e-5 ? dz / dist : facingZ;
    l.remaining = MathUtils.clamp(surface - COMBAT.lungeStopGapM, 0, max);
  }

  const activeSec = o.attack === 'kick' ? COMBAT.kickActiveSec : COMBAT.strikeActiveSec;
  l.speed = l.remaining / (activeSec * COMBAT.strikePeakFraction);
}

export function stepStrikeLunge(
  l: StrikeLunge,
  pos: Vector3,
  world: World,
  radius: number,
  dt: number,
): void {
  const d = Math.min(l.remaining, l.speed * dt);
  if (d <= 0) return;
  pos.x += l.dirX * d;
  pos.z += l.dirZ * d;
  resolveCollisions(world, pos, radius);
  l.remaining -= d;
}

export function cancelStrikeLunge(l: StrikeLunge): void {
  l.remaining = 0;
}
