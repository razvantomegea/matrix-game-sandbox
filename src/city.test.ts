import { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import type { CanvasFactory } from './canvas';
import { fakeCanvasFactory } from './canvas.fake';
import { buildCity } from './city';
import { CITY } from './config';

describe('buildCity', () => {
  it('generates deterministic boxes with footprint >= CITY.minFootprint and <= 3 building InstancedMeshes (R-02, T1)', () => {
    const cityA = buildCity(fakeCanvasFactory);
    const cityB = buildCity(fakeCanvasFactory);

    expect(cityA.boxes.length).toBeGreaterThan(CITY.blocksX * CITY.blocksZ);
    expect(cityA.boxes).toEqual(cityB.boxes);

    for (const box of cityA.boxes) {
      expect(box.maxX - box.minX).toBeGreaterThanOrEqual(CITY.minFootprint);
      expect(box.maxZ - box.minZ).toBeGreaterThanOrEqual(CITY.minFootprint);
      expect(box.height).toBeGreaterThanOrEqual(CITY.minH);
      expect(box.height).toBeLessThanOrEqual(CITY.maxH);
    }

    // Spawn intersection (0, 0) stays clear of buildings
    const overlapsOrigin = cityA.boxes.some(
      (b) => b.minX <= 2 && b.maxX >= -2 && b.minZ <= 2 && b.maxZ >= -2,
    );
    expect(overlapsOrigin).toBe(false);

    const buildingMeshes = cityA.group.children.filter(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh && child.userData.role === 'building',
    );
    expect(buildingMeshes.length).toBeGreaterThan(0);
    expect(buildingMeshes.length).toBeLessThanOrEqual(3);
    expect(cityA.buildingMeshCount).toBe(buildingMeshes.length);
  });

  it('throws at startup when the 2D canvas context is unavailable', () => {
    const nullFactory: CanvasFactory = (size) => ({
      width: size,
      height: size,
      getContext: () => null,
    });
    expect(() => buildCity(nullFactory)).toThrow();
  });
});
