import { MathUtils, Vector3 } from 'three';

export interface Box {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  height: number;
}

export interface World {
  boxes: Box[];
  cell: number;
  grid: Map<string, number[]>;
}

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function buildWorld(boxes: Box[], cell: number): World {
  const grid = new Map<string, number[]>();

  for (let i = 0; i < boxes.length; i += 1) {
    const b = boxes[i];
    if (!b) continue;
    const minCx = Math.floor(b.minX / cell);
    const maxCx = Math.floor(b.maxX / cell);
    const minCz = Math.floor(b.minZ / cell);
    const maxCz = Math.floor(b.maxZ / cell);

    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cz = minCz; cz <= maxCz; cz += 1) {
        const key = cellKey(cx, cz);
        const bucket = grid.get(key);
        if (bucket) {
          bucket.push(i);
        } else {
          grid.set(key, [i]);
        }
      }
    }
  }

  return { boxes, cell, grid };
}

function forEachNearbyBox(w: World, x: number, z: number, visit: (b: Box) => void): void {
  const cx = Math.floor(x / w.cell);
  const cz = Math.floor(z / w.cell);
  const seen = new Set<number>();

  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      const bucket = w.grid.get(cellKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (const idx of bucket) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const box = w.boxes[idx];
        if (box) {
          visit(box);
        }
      }
    }
  }
}

export function groundHeightAt(
  w: World,
  x: number,
  z: number,
  footY: number,
  prevFootY = footY,
): number {
  const ceiling = Math.max(footY + 0.5, prevFootY);
  let highest = 0;

  forEachNearbyBox(w, x, z, (b) => {
    if (
      x >= b.minX &&
      x <= b.maxX &&
      z >= b.minZ &&
      z <= b.maxZ &&
      b.height <= ceiling &&
      b.height > highest
    ) {
      highest = b.height;
    }
  });

  return highest;
}

export function resolveCollisions(w: World, pos: Vector3, radius: number): Vector3 {
  forEachNearbyBox(w, pos.x, pos.z, (b) => {
    if (b.height <= pos.y + 1e-4) {
      return;
    }

    const inside =
      pos.x >= b.minX && pos.x <= b.maxX && pos.z >= b.minZ && pos.z <= b.maxZ;

    if (inside) {
      const penWest = pos.x - b.minX + radius;
      const penEast = b.maxX - pos.x + radius;
      const penNorth = pos.z - b.minZ + radius;
      const penSouth = b.maxZ - pos.z + radius;
      const minPen = Math.min(penWest, penEast, penNorth, penSouth);

      if (minPen === penWest) {
        pos.x = b.minX - radius;
      } else if (minPen === penEast) {
        pos.x = b.maxX + radius;
      } else if (minPen === penNorth) {
        pos.z = b.minZ - radius;
      } else {
        pos.z = b.maxZ + radius;
      }
      return;
    }

    const clampedX = MathUtils.clamp(pos.x, b.minX, b.maxX);
    const clampedZ = MathUtils.clamp(pos.z, b.minZ, b.maxZ);
    const dx = pos.x - clampedX;
    const dz = pos.z - clampedZ;
    const distSq = dx * dx + dz * dz;

    if (distSq > 0 && distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      const push = (radius - dist) / dist;
      pos.x += dx * push;
      pos.z += dz * push;
    }
  });

  return pos;
}

export function nearestWall(
  w: World,
  pos: Vector3,
  reach: number,
): { normal: Vector3; dist: number } | null {
  let bestDist = reach + 1;
  let bestNormal: Vector3 | null = null;

  forEachNearbyBox(w, pos.x, pos.z, (b) => {
    if (b.height <= pos.y + 0.5) {
      return;
    }

    const clampedX = MathUtils.clamp(pos.x, b.minX, b.maxX);
    const clampedZ = MathUtils.clamp(pos.z, b.minZ, b.maxZ);
    const dx = pos.x - clampedX;
    const dz = pos.z - clampedZ;
    const dist = Math.hypot(dx, dz);

    if (dist > 0 && dist <= reach && dist < bestDist) {
      bestDist = dist;
      bestNormal = new Vector3(dx / dist, 0, dz / dist);
    }
  });

  if (!bestNormal) {
    return null;
  }

  return { normal: bestNormal, dist: bestDist };
}
