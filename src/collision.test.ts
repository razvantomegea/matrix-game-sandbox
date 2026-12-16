import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  type Box,
  buildWorld,
  groundHeightAt,
  nearestWall,
  resolveCollisions,
} from './collision';

const tower: Box = { minX: 0, maxX: 10, minZ: 0, maxZ: 10, height: 50 };

describe('collision', () => {
  it('returns roof height 50 on top of a 10x10x50 box and 0 beside it', () => {
    const world = buildWorld([tower], 20);
    expect(groundHeightAt(world, 5, 5, 50)).toBe(50);
    expect(groundHeightAt(world, -1, 5, 50)).toBe(0);
    expect(groundHeightAt(world, 5, 5, 10)).toBe(0);
  });

  it('catches fast falls and supersonic dives via swept prevFootY (S1)', () => {
    const world = buildWorld([tower], 20);
    expect(groundHeightAt(world, 5, 5, 49.2, 50.1)).toBe(50);
    expect(groundHeightAt(world, 5, 5, 48.1, 50.05)).toBe(50);
  });

  it('pushes a position inside a side face out by at least radius', () => {
    const world = buildWorld([tower], 20);
    const radius = 0.4;
    const pos = new Vector3(0.2, 5, 5);
    resolveCollisions(world, pos, radius);
    expect(pos.x).toBeLessThanOrEqual(-radius + 1e-6);
    expect(pos.z).toBe(5);
  });

  it('does not push horizontally out of a roof the player is standing on', () => {
    const world = buildWorld([tower], 20);
    const pos = new Vector3(5, 50, 5);
    resolveCollisions(world, pos, 0.4);
    expect(pos.x).toBe(5);
    expect(pos.z).toBe(5);
  });

  it('finds nearestWall at 0.6 m with normal (-1, 0, 0) and returns null for a 2 m gap', () => {
    const world = buildWorld([tower], 20);
    const hit = nearestWall(world, new Vector3(-0.6, 10, 5), 0.8);
    expect(hit).not.toBeNull();
    expect(hit?.dist).toBeCloseTo(0.6, 6);
    expect(hit?.normal.x).toBeCloseTo(-1, 6);
    expect(hit?.normal.y).toBeCloseTo(0, 6);
    expect(hit?.normal.z).toBeCloseTo(0, 6);

    const miss = nearestWall(world, new Vector3(-2.0, 10, 5), 0.8);
    expect(miss).toBeNull();
  });
});
