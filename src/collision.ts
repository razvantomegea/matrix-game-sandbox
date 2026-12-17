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

export interface WallSlam {
  normal: Vector3;
  speed: number;
}

/** pre/post = position before/after resolveCollisions; returns null when no horizontal push-out or into-wall speed < threshold. */
export function detectWallSlam(
  pre: Vector3,
  post: Vector3,
  vel: Vector3,
  threshold: number,
): WallSlam | null {
  const pushX = post.x - pre.x;
  const pushZ = post.z - pre.z;
  const pushLen = Math.hypot(pushX, pushZ);
  if (pushLen < 1e-4) {
    return null;
  }
  const nx = pushX / pushLen;
  const nz = pushZ / pushLen;
  const into = -(vel.x * nx + vel.z * nz);
  if (into < threshold) {
    return null;
  }
  return { normal: new Vector3(nx, 0, nz), speed: into };
}

export interface RaycastHit {
  t: number;
  point: Vector3;
  normal: Vector3;
}

function rayPoint(origin: Vector3, target: Vector3, t: number): Vector3 {
  return new Vector3(
    origin.x + (target.x - origin.x) * t,
    origin.y + (target.y - origin.y) * t,
    origin.z + (target.z - origin.z) * t,
  );
}

function considerHit(
  best: RaycastHit | null,
  t: number,
  origin: Vector3,
  target: Vector3,
  normal: Vector3,
): RaycastHit | null {
  if (t < 0 || t > 1) {
    return best;
  }
  if (best && t >= best.t) {
    return best;
  }
  return { t, point: rayPoint(origin, target, t), normal };
}

function slabBoxHit(
  origin: Vector3,
  target: Vector3,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): RaycastHit | null {
  const inside =
    origin.x > minX &&
    origin.x < maxX &&
    origin.y > minY &&
    origin.y < maxY &&
    origin.z > minZ &&
    origin.z < maxZ;

  if (inside) {
    const penWest = origin.x - minX;
    const penEast = maxX - origin.x;
    const penDown = origin.y - minY;
    const penUp = maxY - origin.y;
    const penNorth = origin.z - minZ;
    const penSouth = maxZ - origin.z;
    const minPen = Math.min(penWest, penEast, penDown, penUp, penNorth, penSouth);
    let normal = new Vector3(-1, 0, 0);
    if (minPen === penEast) {
      normal = new Vector3(1, 0, 0);
    } else if (minPen === penDown) {
      normal = new Vector3(0, -1, 0);
    } else if (minPen === penUp) {
      normal = new Vector3(0, 1, 0);
    } else if (minPen === penNorth) {
      normal = new Vector3(0, 0, -1);
    } else if (minPen === penSouth) {
      normal = new Vector3(0, 0, 1);
    }
    return { t: 0, point: origin.clone(), normal };
  }

  let tMin = 0;
  let tMax = 1;
  let entryNormal = new Vector3(0, 0, 0);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;

  const axes: {
    start: number;
    delta: number;
    minB: number;
    maxB: number;
    neg: Vector3;
    pos: Vector3;
  }[] = [
    {
      start: origin.x,
      delta: dx,
      minB: minX,
      maxB: maxX,
      neg: new Vector3(-1, 0, 0),
      pos: new Vector3(1, 0, 0),
    },
    {
      start: origin.y,
      delta: dy,
      minB: minY,
      maxB: maxY,
      neg: new Vector3(0, -1, 0),
      pos: new Vector3(0, 1, 0),
    },
    {
      start: origin.z,
      delta: dz,
      minB: minZ,
      maxB: maxZ,
      neg: new Vector3(0, 0, -1),
      pos: new Vector3(0, 0, 1),
    },
  ];

  for (const axis of axes) {
    if (Math.abs(axis.delta) < 1e-8) {
      if (axis.start <= axis.minB || axis.start >= axis.maxB) {
        return null;
      }
      continue;
    }

    let t1 = (axis.minB - axis.start) / axis.delta;
    let t2 = (axis.maxB - axis.start) / axis.delta;
    let n1 = axis.neg;
    let n2 = axis.pos;
    if (t1 > t2) {
      const swapT = t1;
      t1 = t2;
      t2 = swapT;
      const swapN = n1;
      n1 = n2;
      n2 = swapN;
    }

    if (t1 > tMin) {
      tMin = t1;
      entryNormal = n1.clone();
    }
    tMax = Math.min(tMax, t2);
    if (tMax <= tMin) {
      return null;
    }
  }

  if (tMin === 0) {
    const dir = new Vector3(dx, dy, dz);
    if (dir.dot(entryNormal) >= 0) {
      return null;
    }
  }

  return {
    t: tMin,
    point: rayPoint(origin, target, tMin),
    normal: entryNormal,
  };
}

export function raycastWorld(
  w: World,
  origin: Vector3,
  target: Vector3,
  padding = 0,
): RaycastHit | null {
  const pad = Math.max(0, padding);
  let best: RaycastHit | null = null;

  if (origin.y < pad || (origin.y <= pad && target.y < origin.y)) {
    best = considerHit(best, 0, origin, target, new Vector3(0, 1, 0));
  } else if (origin.y > pad && target.y <= pad) {
    const dy = origin.y - target.y;
    if (dy > 1e-8) {
      const t = (origin.y - pad) / dy;
      best = considerHit(best, t, origin, target, new Vector3(0, 1, 0));
    }
  }

  const minX = Math.min(origin.x, target.x) - pad;
  const maxX = Math.max(origin.x, target.x) + pad;
  const minZ = Math.min(origin.z, target.z) - pad;
  const maxZ = Math.max(origin.z, target.z) + pad;
  const minCx = Math.floor(minX / w.cell);
  const maxCx = Math.floor(maxX / w.cell);
  const minCz = Math.floor(minZ / w.cell);
  const maxCz = Math.floor(maxZ / w.cell);
  const seen = new Set<number>();

  for (let cx = minCx; cx <= maxCx; cx += 1) {
    for (let cz = minCz; cz <= maxCz; cz += 1) {
      const bucket = w.grid.get(cellKey(cx, cz));
      if (!bucket) {
        continue;
      }
      for (const idx of bucket) {
        if (seen.has(idx)) {
          continue;
        }
        seen.add(idx);
        const b = w.boxes[idx];
        if (!b) {
          continue;
        }
        const hit = slabBoxHit(
          origin,
          target,
          b.minX - pad,
          b.maxX + pad,
          0,
          b.height + pad,
          b.minZ - pad,
          b.maxZ + pad,
        );
        if (hit && (!best || hit.t < best.t)) {
          best = hit;
        }
      }
    }
  }

  return best;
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
