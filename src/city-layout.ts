import type { Box } from './collision';
import { CITY } from './config';

export const LAMP_HEIGHT = 7.2;

export interface TransformSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY?: number;
  colorHex?: number;
}

export interface CityLayout {
  boxes: Box[];
  archetypes: [TransformSpec[], TransformSpec[], TransformSpec[]];
  hvacs: TransformSpec[];
  waterTowers: TransformSpec[];
  antennas: TransformSpec[];
  lampPoles: TransformSpec[];
  lampHeads: TransformSpec[];
  neonSigns: TransformSpec[];
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function blockMinCoord(index: number, blockCount: number): number {
  const pitch = CITY.blockSize + CITY.streetWidth;
  return (index - blockCount / 2) * pitch + CITY.streetWidth / 2;
}

export function generateCityLayout(rng: () => number): CityLayout {
  const boxes: Box[] = [];
  const archetypes: [TransformSpec[], TransformSpec[], TransformSpec[]] = [[], [], []];
  const hvacs: TransformSpec[] = [];
  const waterTowers: TransformSpec[] = [];
  const antennas: TransformSpec[] = [];
  const lampPoles: TransformSpec[] = [];
  const lampHeads: TransformSpec[] = [];
  const neonSigns: TransformSpec[] = [];

  const halfBlocksX = CITY.blocksX / 2;
  const halfBlocksZ = CITY.blocksZ / 2;
  const maxBlocks = Math.max(CITY.blocksX, CITY.blocksZ);

  for (let bx = 0; bx < CITY.blocksX; bx += 1) {
    const blockMinX = blockMinCoord(bx, CITY.blocksX);
    for (let bz = 0; bz < CITY.blocksZ; bz += 1) {
      const blockMinZ = blockMinCoord(bz, CITY.blocksZ);

      lampPoles.push(
        { x: blockMinX - 1.5, y: 0, z: blockMinZ - 1.5, sx: 1, sy: 1, sz: 1 },
        {
          x: blockMinX + CITY.blockSize + 1.5,
          y: 0,
          z: blockMinZ + CITY.blockSize + 1.5,
          sx: 1,
          sy: 1,
          sz: 1,
        },
      );
      lampHeads.push(
        { x: blockMinX - 1.5, y: LAMP_HEIGHT, z: blockMinZ - 1.5, sx: 1, sy: 1, sz: 1 },
        {
          x: blockMinX + CITY.blockSize + 1.5,
          y: LAMP_HEIGHT,
          z: blockMinZ + CITY.blockSize + 1.5,
          sx: 1,
          sy: 1,
          sz: 1,
        },
      );

      const distFromCenter = Math.hypot(bx - halfBlocksX + 0.5, bz - halfBlocksZ + 0.5);
      const downtownBoost = Math.max(0.25, 1 - distFromCenter / (maxBlocks * 0.65));

      const layoutRoll = rng();
      const lots: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];

      if (layoutRoll < 0.25) {
        const inset = 2 + rng() * 4;
        lots.push({
          minX: blockMinX + inset,
          maxX: blockMinX + CITY.blockSize - inset,
          minZ: blockMinZ + inset,
          maxZ: blockMinZ + CITY.blockSize - inset,
        });
      } else if (layoutRoll < 0.55) {
        const midX = blockMinX + CITY.blockSize / 2;
        lots.push(
          {
            minX: blockMinX + 2,
            maxX: midX - 2,
            minZ: blockMinZ + 3,
            maxZ: blockMinZ + CITY.blockSize - 3,
          },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: blockMinZ + 3,
            maxZ: blockMinZ + CITY.blockSize - 3,
          },
        );
      } else {
        const midX = blockMinX + CITY.blockSize / 2;
        const midZ = blockMinZ + CITY.blockSize / 2;
        lots.push(
          { minX: blockMinX + 2, maxX: midX - 2, minZ: blockMinZ + 2, maxZ: midZ - 2 },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: blockMinZ + 2,
            maxZ: midZ - 2,
          },
          {
            minX: blockMinX + 2,
            maxX: midX - 2,
            minZ: midZ + 2,
            maxZ: blockMinZ + CITY.blockSize - 2,
          },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: midZ + 2,
            maxZ: blockMinZ + CITY.blockSize - 2,
          },
        );
      }

      for (const lot of lots) {
        const rawW = lot.maxX - lot.minX - rng() * 4;
        const rawD = lot.maxZ - lot.minZ - rng() * 4;
        const w = Math.max(CITY.minFootprint, rawW);
        const d = Math.max(CITY.minFootprint, rawD);
        const cx = (lot.minX + lot.maxX) / 2;
        const cz = (lot.minZ + lot.maxZ) / 2;

        const heightFactor = rng() ** 1.35 * (0.45 + 0.55 * downtownBoost);
        const h = Math.round(
          CITY.minH + Math.min(1, heightFactor) * (CITY.maxH - CITY.minH),
        );

        const box: Box = {
          minX: cx - w / 2,
          maxX: cx + w / 2,
          minZ: cz - d / 2,
          maxZ: cz + d / 2,
          height: h,
        };
        boxes.push(box);

        const archetypeIdx: 0 | 1 | 2 = h > 155 ? 0 : h > 85 ? 1 : 2;
        archetypes[archetypeIdx].push({
          x: cx,
          y: 0,
          z: cz,
          sx: w,
          sy: h,
          sz: d,
        });

        hvacs.push({
          x: cx + (rng() - 0.5) * (w * 0.45),
          y: h,
          z: cz + (rng() - 0.5) * (d * 0.45),
          sx: 2.8 + rng() * 2.2,
          sy: 1.6 + rng() * 1.1,
          sz: 2.4 + rng() * 2.0,
        });

        if (archetypeIdx === 2 && rng() < 0.45) {
          waterTowers.push({
            x: cx - w * 0.22,
            y: h,
            z: cz - d * 0.22,
            sx: 1,
            sy: 1,
            sz: 1,
          });
        }

        if (h > 130 && rng() < 0.55) {
          antennas.push({
            x: cx,
            y: h,
            z: cz,
            sx: 1,
            sy: 14 + rng() * 16,
            sz: 1,
          });
        }

        if (rng() < 0.14) {
          const signColors = [0x39ff88, 0x7affc6, 0x1ee69f];
          const chosen = signColors[Math.floor(rng() * signColors.length)] ?? 0x39ff88;
          neonSigns.push({
            x: box.minX - 0.12,
            y: Math.min(h - 10, 14 + rng() * 18),
            z: cz,
            sx: 0.15,
            sy: 7 + rng() * 6,
            sz: 2.4,
            colorHex: chosen,
          });
        }
      }
    }
  }

  return {
    boxes,
    archetypes,
    hvacs,
    waterTowers,
    antennas,
    lampPoles,
    lampHeads,
    neonSigns,
  };
}
