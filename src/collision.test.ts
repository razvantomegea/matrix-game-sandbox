import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  type Box,
  buildWorld,
  detectWallSlam,
  groundHeightAt,
  nearestWall,
  raycastWorld,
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

  it('catches fast falls and supersonic dives via swept prevFootY', () => {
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

  it('raycastWorld hits padded west face, interior t=0, rejects outward boundary, and hits ground', () => {
    const world = buildWorld([tower], 20);
    const pad = 0.22;

    const exterior = raycastWorld(
      world,
      new Vector3(-2, 5, 5),
      new Vector3(5, 5, 5),
      pad,
    );
    expect(exterior).not.toBeNull();
    expect(exterior?.point.x).toBeCloseTo(-pad, 5);
    expect(exterior?.normal.x).toBeCloseTo(-1, 6);
    expect(exterior?.normal.y).toBeCloseTo(0, 6);
    expect(exterior?.normal.z).toBeCloseTo(0, 6);

    const interior = raycastWorld(world, new Vector3(0, 5, 5), new Vector3(5, 5, 5), pad);
    expect(interior?.t).toBe(0);

    const outward = raycastWorld(
      world,
      new Vector3(-pad, 5, 5),
      new Vector3(-3, 5, 5),
      pad,
    );
    expect(outward).toBeNull();

    const ground = raycastWorld(
      world,
      new Vector3(20, 2, 20),
      new Vector3(20, -1, 20),
      pad,
    );
    expect(ground).not.toBeNull();
    expect(ground?.point.y).toBeCloseTo(pad, 5);
    expect(ground?.normal.y).toBeCloseTo(1, 6);

    const onFaceOutward = raycastWorld(
      world,
      new Vector3(0, 5, 5),
      new Vector3(-3, 5, 5),
      0,
    );
    expect(onFaceOutward).toBeNull();
  });

  it('detectWallSlam reports into-wall speed when push-out exceeds threshold', () => {
    const slam = detectWallSlam(
      new Vector3(0, 0, 0),
      new Vector3(-0.1, 0, 0),
      new Vector3(12, 0, 0),
      11,
    );
    expect(slam).not.toBeNull();
    expect(slam?.normal.x).toBeCloseTo(-1, 5);
    expect(slam?.normal.y).toBeCloseTo(0, 5);
    expect(slam?.normal.z).toBeCloseTo(0, 5);
    expect(slam?.speed).toBeCloseTo(12, 5);

    expect(
      detectWallSlam(
        new Vector3(0, 0, 0),
        new Vector3(-0.1, 0, 0),
        new Vector3(5, 0, 0),
        11,
      ),
    ).toBeNull();

    expect(
      detectWallSlam(
        new Vector3(1, 0, 0),
        new Vector3(1, 0, 0),
        new Vector3(12, 0, 0),
        11,
      ),
    ).toBeNull();

    expect(
      detectWallSlam(
        new Vector3(0, 0, 0),
        new Vector3(-0.1, 0, 0),
        new Vector3(0, 0, 12),
        11,
      ),
    ).toBeNull();
  });

  it('detectWallSlam fires after resolveCollisions on a hard wall hit', () => {
    const wall: Box = { minX: 5, maxX: 20, minZ: -10, maxZ: 10, height: 30 };
    const world = buildWorld([wall], 40);
    const radius = 0.42;
    const vel = new Vector3(17.6, 0, 0);
    const pos = new Vector3(4.7, 0, 0);
    pos.x += vel.x * (1 / 120);
    pos.z += vel.z * (1 / 120);
    const pre = pos.clone();
    resolveCollisions(world, pos, radius);
    const slam = detectWallSlam(pre, pos, vel, 11);
    expect(slam).not.toBeNull();
    expect(slam?.speed).toBeGreaterThanOrEqual(11);
  });
});
