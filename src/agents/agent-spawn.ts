import { Vector3 } from 'three';
import { raycastWorld, resolveCollisions, type World } from '../collision';
import { AGENT, CITY, PLAYER } from '../config';

const PITCH = CITY.blockSize + CITY.streetWidth;

function streetLines(): { axis: 'x' | 'z'; coord: number }[] {
  const lines: { axis: 'x' | 'z'; coord: number }[] = [];
  const kMin = -CITY.blocksX / 2;
  const kMax = CITY.blocksX / 2;
  for (let k = kMin; k <= kMax; k += 1) {
    lines.push({ axis: 'x', coord: k * PITCH });
    lines.push({ axis: 'z', coord: k * PITCH });
  }
  return lines;
}

function clampLine(axis: 'x' | 'z', along: number): number {
  const half = axis === 'x' ? (CITY.blocksX / 2) * PITCH : (CITY.blocksZ / 2) * PITCH;
  return Math.max(-half, Math.min(half, along));
}

function sampleOnLine(
  axis: 'x' | 'z',
  coord: number,
  neoPos: Vector3,
  rng: () => number,
): Vector3 | null {
  const p = axis === 'x' ? Math.abs(neoPos.x - coord) : Math.abs(neoPos.z - coord);
  if (p > AGENT.spawnMaxDist) return null;
  const sMin = Math.sqrt(Math.max(0, AGENT.spawnMinDist ** 2 - p ** 2));
  const sMax = Math.sqrt(AGENT.spawnMaxDist ** 2 - p ** 2);
  if (!(sMax >= sMin) || !Number.isFinite(sMax)) return null;

  let s: number;
  if (sMin <= 1e-9) {
    s = (rng() * 2 - 1) * sMax;
  } else {
    const span = sMax - sMin;
    const pick = rng() < 0.5 ? -1 : 1;
    s = pick * (sMin + rng() * span);
  }
  const foot = axis === 'x' ? neoPos.z : neoPos.x;
  const along = clampLine(axis, foot + s);
  const c = axis === 'x' ? new Vector3(coord, 0, along) : new Vector3(along, 0, coord);
  const dist = Math.hypot(c.x - neoPos.x, c.z - neoPos.z);
  if (dist < AGENT.spawnMinDist - 0.5 || dist > AGENT.spawnMaxDist + 0.5) {
    return null;
  }
  return c;
}

export function pickStreetSpawn(
  world: World,
  neoPos: Vector3,
  neoForward: Vector3,
  rng: () => number,
): Vector3 {
  const lines = streetLines();
  const candidates: Vector3[] = [];
  for (let i = 0; i < AGENT.spawnSamples; i += 1) {
    const near = lines.filter((l) => {
      const p =
        l.axis === 'x' ? Math.abs(neoPos.x - l.coord) : Math.abs(neoPos.z - l.coord);
      return p <= AGENT.spawnMaxDist;
    });
    const pool = near.length > 0 ? near : lines;
    const line = pool[Math.floor(rng() * pool.length)];
    if (!line) continue;
    let c = sampleOnLine(line.axis, line.coord, neoPos, rng);
    if (!c && near.length === 0) {
      const foot = line.axis === 'x' ? neoPos.z : neoPos.x;
      const along = clampLine(line.axis, foot);
      c =
        line.axis === 'x'
          ? new Vector3(line.coord, 0, along)
          : new Vector3(along, 0, line.coord);
    }
    if (c) candidates.push(c);
  }

  if (candidates.length === 0) {
    const fallback = new Vector3(neoPos.x, 0, neoPos.z - AGENT.spawnMinDist);
    resolveCollisions(world, fallback, AGENT.radius);
    return fallback;
  }

  const fLen = Math.hypot(neoForward.x, neoForward.z) || 1;
  const fx = neoForward.x / fLen;
  const fz = neoForward.z / fLen;
  const neoEye = new Vector3(neoPos.x, neoPos.y + PLAYER.eyeHeight, neoPos.z);
  const preferred = candidates.filter((c) => {
    const dx = c.x - neoPos.x;
    const dz = c.z - neoPos.z;
    const len = Math.hypot(dx, dz) || 1;
    const dot = fx * (dx / len) + fz * (dz / len);
    if (dot < 0.2) return true;
    return raycastWorld(world, neoEye, new Vector3(c.x, 1.6, c.z), 0) !== null;
  });
  const chosen = preferred[0] ?? candidates[0];
  if (!chosen) {
    const fallback = new Vector3(neoPos.x, 0, neoPos.z - AGENT.spawnMinDist);
    resolveCollisions(world, fallback, AGENT.radius);
    return fallback;
  }
  chosen.y = 0;
  resolveCollisions(world, chosen, AGENT.radius);
  return chosen;
}
