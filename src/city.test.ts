import {
  AdditiveBlending,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Texture,
} from 'three';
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

  const buildingMeshesOf = (city: ReturnType<typeof buildCity>): InstancedMesh[] =>
    city.group.children.filter(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh &&
        child.material instanceof MeshStandardMaterial &&
        child.material.emissiveMap !== null,
    );
  const groundOf = (city: ReturnType<typeof buildCity>): MeshPhysicalMaterial => {
    const ground = city.group.children.find(
      (child): child is Mesh =>
        child instanceof Mesh && child.geometry instanceof PlaneGeometry,
    );
    if (!(ground?.material instanceof MeshPhysicalMaterial)) {
      throw new Error('ground mesh with MeshPhysicalMaterial not found');
    }
    return ground.material;
  };
  const poolsOf = (city: ReturnType<typeof buildCity>): InstancedMesh => {
    const pools = city.group.children.find(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh &&
        child.material instanceof MeshBasicMaterial &&
        child.material.blending === AdditiveBlending,
    );
    if (!pools) throw new Error('lamp pools not found');
    return pools;
  };

  it('pairs albedo, normal, and roughness maps on every building archetype and the ground', () => {
    const city = buildCity(fakeCanvasFactory);
    const meshes = buildingMeshesOf(city);
    expect(meshes).toHaveLength(3);

    const albedos = new Set<Texture | null>();
    for (const mesh of meshes) {
      const material = mesh.material;
      if (!(material instanceof MeshStandardMaterial)) throw new Error('bad material');
      expect(material.map).not.toBeNull();
      expect(material.normalMap).not.toBeNull();
      expect(material.roughnessMap).not.toBeNull();
      albedos.add(material.map);
    }
    expect(albedos.size).toBe(3);

    const ground = groundOf(city);
    expect(ground.map).not.toBeNull();
    expect(ground.normalMap).not.toBeNull();
    expect(ground.roughnessMap).not.toBeNull();
  });

  it('starts nocturnal and wet with lit windows, visible lamp pools, and clearcoat asphalt', () => {
    const city = buildCity(fakeCanvasFactory);
    const [glass] = buildingMeshesOf(city).map((m) => m.material);
    const ground = groundOf(city);

    expect(glass instanceof MeshStandardMaterial && glass.emissiveIntensity).toBe(0.75);
    expect(poolsOf(city).visible).toBe(true);
    expect(ground.clearcoat).toBeCloseTo(0.65, 10);
    expect(ground.roughness).toBeCloseTo(0.42, 10);
  });

  it('dims windows and lamps and hides light pools in daytime', () => {
    const city = buildCity(fakeCanvasFactory);
    const emissives = (): number[] =>
      buildingMeshesOf(city).map((m) =>
        m.material instanceof MeshStandardMaterial ? m.material.emissiveIntensity : -1,
      );
    const night = emissives();

    city.setEnvironmentState({ dayBlend: 1, wetness: 1 });
    const day = emissives();
    day.forEach((value, i) => {
      expect(value).toBeCloseTo((night[i] ?? 0) * 0.06, 10);
    });
    expect(poolsOf(city).visible).toBe(false);
  });

  it('dries the street: clearcoat 0.65 to 0, roughness 0.42 to 0.92, envMap scaled', () => {
    const city = buildCity(fakeCanvasFactory);
    const ground = groundOf(city);
    const envMap = new Texture();

    city.setEnvironmentState({ dayBlend: 1, wetness: 0, envMap, envIntensity: 1.15 });
    expect(ground.clearcoat).toBe(0);
    expect(ground.roughness).toBeCloseTo(0.92, 10);
    expect(ground.envMap).toBe(envMap);
    expect(ground.envMapIntensity).toBeCloseTo(0.22 * 1.15, 10);

    const [glass] = buildingMeshesOf(city).map((m) => m.material);
    expect(glass instanceof MeshStandardMaterial && glass.envMap).toBe(envMap);
    expect(glass instanceof MeshStandardMaterial && glass.envMapIntensity).toBeCloseTo(
      1.35 * 1.15,
      10,
    );

    city.setEnvironmentState({ dayBlend: 0, wetness: 1 });
    expect(ground.clearcoat).toBeCloseTo(0.65, 10);
    expect(ground.envMap).toBeNull();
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
