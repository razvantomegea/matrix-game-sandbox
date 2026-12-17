import { MathUtils, Vector3 } from 'three';
import { type Box, raycastWorld, type World } from '../collision';
import { AGENT, PLAYER } from '../config';

export interface LeapPlan {
  landing: Vector3;
  vel: Vector3;
  durationSec: number;
}

function horizDist(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function collectCandidates(world: World, from: Vector3, target: Vector3): Box[] {
  const cx = Math.floor(((from.x + target.x) * 0.5) / world.cell);
  const cz = Math.floor(((from.z + target.z) * 0.5) / world.cell);
  const seen = new Set<number>();
  const out: Box[] = [];
  const add = (idx: number) => {
    if (seen.has(idx)) return;
    seen.add(idx);
    const box = world.boxes[idx];
    if (box) out.push(box);
  };
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      const bucket = world.grid.get(`${cx + dx},${cz + dz}`);
      if (bucket) for (const idx of bucket) add(idx);
    }
  }
  for (let i = 0; i < world.boxes.length; i += 1) {
    const box = world.boxes[i];
    if (
      box &&
      !seen.has(i) &&
      target.x >= box.minX &&
      target.x <= box.maxX &&
      target.z >= box.minZ &&
      target.z <= box.maxZ
    ) {
      out.push(box);
    }
  }
  return out;
}

function roofLanding(box: Box, target: Vector3): Vector3 {
  const i = 1.5;
  return new Vector3(
    MathUtils.clamp(target.x, box.minX + i, box.maxX - i),
    box.height,
    MathUtils.clamp(target.z, box.minZ + i, box.maxZ - i),
  );
}

function hitLandingBox(hit: { point: Vector3 }, box: Box, pad: number): boolean {
  return (
    hit.point.x >= box.minX - pad &&
    hit.point.x <= box.maxX + pad &&
    hit.point.z >= box.minZ - pad &&
    hit.point.z <= box.maxZ + pad
  );
}

function arcOk(
  world: World,
  from: Vector3,
  landing: Vector3,
  vel: Vector3,
  T: number,
  box: Box,
): boolean {
  const g = PLAYER.gravity;
  const lift = AGENT.radius + 0.05;
  const pad = AGENT.radius;
  const pts: Vector3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const t = (T * i) / 8;
    if (i === 0) pts.push(new Vector3(from.x, from.y + lift, from.z));
    else if (i === 8) pts.push(new Vector3(landing.x, landing.y + lift, landing.z));
    else {
      pts.push(
        new Vector3(
          from.x + vel.x * t,
          from.y + vel.y * t - 0.5 * g * t * t,
          from.z + vel.z * t,
        ),
      );
    }
  }
  for (let i = 0; i < 7; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) return false;
    const hit = raycastWorld(world, a, b, pad);
    if (hit) return false;
  }
  const a = pts[7];
  const b = pts[8];
  if (!a || !b) return false;
  const hit = raycastWorld(world, a, b, pad);
  if (!hit) return true;
  if (hit.normal.y !== 1) return false;
  return hitLandingBox(hit, box, pad);
}

export function planLeap(
  world: World,
  from: Vector3,
  target: Vector3,
  maxLandingY: number,
): LeapPlan | null {
  const fromDist = from.distanceTo(target);
  const scored: { box: Box; landing: Vector3; dist: number }[] = [];
  for (const box of collectCandidates(world, from, target)) {
    const onSource =
      from.x >= box.minX &&
      from.x <= box.maxX &&
      from.z >= box.minZ &&
      from.z <= box.maxZ &&
      Math.abs(box.height - from.y) < 0.1;
    if (onSource) continue;
    const rise = box.height - from.y;
    if (rise <= 0.5 || rise > AGENT.leapMaxRise || box.height > maxLandingY) continue;
    const landing = roofLanding(box, target);
    if (horizDist(landing, from) > AGENT.leapMaxRun) continue;
    if (landing.distanceTo(target) > fromDist - AGENT.leapMinGain) continue;
    scored.push({ box, landing, dist: landing.distanceTo(target) });
  }
  scored.sort((a, b) => a.dist - b.dist);
  const g = PLAYER.gravity;
  for (const c of scored) {
    const rise = c.landing.y - from.y;
    for (
      let clearance = AGENT.leapApexClearance;
      clearance <= AGENT.leapApexMaxClearance;
      clearance += AGENT.leapApexClearance
    ) {
      const h = rise + clearance;
      const vy = Math.sqrt(2 * g * h);
      const T = vy / g + Math.sqrt((2 * (h - rise)) / g);
      if (!(T > 0) || !Number.isFinite(T)) continue;
      const vel = new Vector3((c.landing.x - from.x) / T, vy, (c.landing.z - from.z) / T);
      if (arcOk(world, from, c.landing, vel, T, c.box)) {
        return { landing: c.landing.clone(), vel, durationSec: T };
      }
    }
  }
  return null;
}
