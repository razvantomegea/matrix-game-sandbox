import { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCity, type Canvas2DContextLike, type CanvasFactory } from './city';
import { CITY } from './config';

const stubCanvasFactory: CanvasFactory = (size: number) => {
  const noop = (): void => {};
  const gradient = { addColorStop: noop };
  const ctx: Canvas2DContextLike = {
    fillStyle: '#000',
    fillRect: noop,
    createRadialGradient: () => gradient,
  };
  return {
    width: size,
    height: size,
    getContext: () => ctx,
  };
};

describe('buildCity', () => {
  it('generates deterministic boxes with footprint >= CITY.minFootprint and <= 3 building InstancedMeshes (R-02, T1)', () => {
    const cityA = buildCity(stubCanvasFactory);
    const cityB = buildCity(stubCanvasFactory);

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
});
