import { InstancedMesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import type { CanvasFactory } from './canvas';
import { fakeCanvasFactory } from './canvas.fake';
import { buildCity } from './city';
import { generateCityLayout, mulberry32 } from './city-layout';
import { CITY } from './config';

describe('generateCityLayout', () => {
  it('generates deterministic boxes with footprint >= CITY.minFootprint and a clear spawn without a canvas', () => {
    const layoutA = generateCityLayout(mulberry32(CITY.seed));
    const layoutB = generateCityLayout(mulberry32(CITY.seed));

    expect(layoutA.boxes).toHaveLength(1079);
    expect(layoutA.boxes).toEqual(layoutB.boxes);
    expect(layoutA.boxes[0]).toEqual({
      minX: -787.5531775802374,
      maxX: -762.4468224197626,
      minZ: -785.1123004923575,
      maxZ: -734.8876995076425,
      height: 72,
    });
    expect(layoutA.boxes[layoutA.boxes.length - 1]).toEqual({
      minX: 762.1343722627498,
      maxX: 787.8656277372502,
      minZ: 734.7229472184554,
      maxZ: 785.2770527815446,
      height: 83,
    });

    for (const box of layoutA.boxes) {
      expect(box.maxX - box.minX).toBeGreaterThanOrEqual(CITY.minFootprint);
      expect(box.maxZ - box.minZ).toBeGreaterThanOrEqual(CITY.minFootprint);
      expect(box.height).toBeGreaterThanOrEqual(CITY.minH);
      expect(box.height).toBeLessThanOrEqual(CITY.maxH);
    }

    const overlapsOrigin = layoutA.boxes.some(
      (b) => b.minX <= 2 && b.maxX >= -2 && b.minZ <= 2 && b.maxZ >= -2,
    );
    expect(overlapsOrigin).toBe(false);
  });
});

describe('buildCity', () => {
  it('builds at most 3 building InstancedMeshes matching the generated layout', () => {
    const layout = generateCityLayout(mulberry32(CITY.seed));
    const city = buildCity(fakeCanvasFactory);

    expect(city.boxes).toEqual(layout.boxes);

    const buildingMeshes = city.group.children.filter(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh &&
        child.material instanceof MeshStandardMaterial &&
        child.material.emissiveMap !== null,
    );
    expect(buildingMeshes.length).toBeGreaterThan(0);
    expect(buildingMeshes.length).toBeLessThanOrEqual(3);
    expect(city.buildingMeshCount).toBe(buildingMeshes.length);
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
