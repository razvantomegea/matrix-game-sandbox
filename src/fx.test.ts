import { Mesh, Points, Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CanvasFactory } from './canvas';
import { fakeCanvasFactory } from './canvas.fake';
import { FX } from './config';
import { createFxSystem } from './fx';

describe('createFxSystem', () => {
  it('keeps the last 16 crater decals in FIFO order after 20 dives', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });

    for (let i = 0; i < 20; i += 1) {
      fx.onEvent({
        type: 'impact',
        pos: new Vector3(i * 5, 0, 0),
        strength: 1.5,
      });
    }

    expect(fx.getShakeOffset().length()).toBeGreaterThan(0);

    fx.update(1.5, 1.5, new Vector3());
    expect(scene.children).toHaveLength(FX.maxDecals);
    expect(scene.children.map((child) => child.position.x)).toEqual(
      Array.from({ length: FX.maxDecals }, (_, idx) => (idx + 4) * 5),
    );
  });

  it('orients the boom cone along dir and centres it ahead of a moving eyePos', () => {
    const dirs = [new Vector3(0, 0, -1), new Vector3(1, 1, -1).normalize()];

    for (const dir of dirs) {
      const scene = new Scene();
      const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });

      fx.onEvent({
        type: 'boom',
        pos: new Vector3(0, 10, 0),
        strength: 1,
        dir: dir.clone(),
      });

      const cone = scene.children[0];
      if (!(cone instanceof Mesh)) {
        throw new Error('Expected boom cone mesh');
      }

      const eye1 = new Vector3(10, 20, -30);
      fx.update(0.2, 0.2, eye1);
      const axis1 = new Vector3(0, 1, 0).applyQuaternion(cone.quaternion);
      expect(axis1.x).toBeCloseTo(dir.x, 5);
      expect(axis1.y).toBeCloseTo(dir.y, 5);
      expect(axis1.z).toBeCloseTo(dir.z, 5);
      expect(cone.scale.x).toBeCloseTo(3.5, 5);
      const expected1 = eye1.clone().addScaledVector(dir, 5.5);
      expect(cone.position.distanceTo(expected1)).toBeLessThan(1e-5);

      const eye2 = new Vector3(25, 35, -60);
      fx.update(0.2, 0.2, eye2);
      const axis2 = new Vector3(0, 1, 0).applyQuaternion(cone.quaternion);
      expect(axis2.distanceTo(dir)).toBeLessThan(1e-5);
      expect(cone.scale.x).toBeCloseTo(5, 5);
      const expected2 = eye2.clone().addScaledVector(dir, 7);
      expect(cone.position.distanceTo(expected2)).toBeLessThan(1e-5);
    }
  });

  it('throws at startup when the 2D canvas context is unavailable', () => {
    const nullFactory: CanvasFactory = (size) => ({
      width: size,
      height: size,
      getContext: () => null,
    });
    expect(() =>
      createFxSystem({ scene: new Scene(), makeCanvas: nullFactory }),
    ).toThrow();
  });

  it('shares one dust geometry across launches and leaves no objects in the scene after expiry', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });

    for (let i = 0; i < 20; i += 1) {
      fx.onEvent({
        type: 'launch',
        pos: new Vector3(i, 0, 0),
        strength: 1,
      });
    }

    const dustBursts = scene.children.filter(
      (child): child is Points => child instanceof Points,
    );
    expect(dustBursts).toHaveLength(20);
    const geometries = new Set(dustBursts.map((burst) => burst.geometry));
    expect(geometries.size).toBe(1);

    fx.update(1.5, 1.5, new Vector3());
    expect(scene.children).toHaveLength(0);
  });

  it('spawns shared-geometry parry/impact spark bursts that expire cleanly and decays directional camera punch', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });
    expect(scene.children).toHaveLength(0);

    fx.spawnSparks(new Vector3(0, 1.4, -2), 'parry');
    fx.spawnSparks(new Vector3(0, 1.2, -3), 'impact');

    const sparkBursts = scene.children.filter(
      (child): child is Points => child instanceof Points,
    );
    expect(sparkBursts).toHaveLength(2);
    expect(sparkBursts[0]?.geometry).toBe(sparkBursts[1]?.geometry);

    fx.addCameraPunch(new Vector3(0, 0.05, 0.18));
    const initialPunch = fx.getPunchOffset().length();
    expect(initialPunch).toBeCloseTo(Math.hypot(0.05, 0.18), 5);

    fx.update(0, 0.08, new Vector3());
    const midPunch = fx.getPunchOffset().length();
    expect(midPunch).toBeLessThan(initialPunch);
    expect(midPunch).toBeGreaterThan(0);

    fx.update(0.5, 1.0, new Vector3());
    expect(scene.children).toHaveLength(0);
    expect(fx.getPunchOffset().length()).toBeLessThan(1e-3);
  });

  it('adds one wall-impact decal with local up along the normal and keeps FIFO FX.maxDecals', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });
    const normal = new Vector3(1, 0.5, -1).normalize();

    fx.spawnWallImpact(new Vector3(0, 5, 0), normal, 1);
    const decals = scene.children.filter((child): child is Mesh => child instanceof Mesh);
    expect(decals).toHaveLength(1);
    const up = new Vector3(0, 1, 0).applyQuaternion(
      decals[0]?.quaternion ?? new Quaternion(),
    );
    expect(up.distanceTo(normal)).toBeLessThan(1e-5);

    for (let i = 1; i < FX.maxDecals + 4; i += 1) {
      fx.spawnWallImpact(new Vector3(i * 5, 5, 0), normal, 1);
    }
    fx.update(1.5, 1.5, new Vector3());
    const remaining = scene.children.filter(
      (child): child is Mesh => child instanceof Mesh,
    );
    expect(remaining).toHaveLength(FX.maxDecals);
    expect(scene.children).toHaveLength(FX.maxDecals);
    expect(remaining.map((m) => Math.round(m.position.x / 5))).toEqual(
      Array.from({ length: FX.maxDecals }, (_, idx) => idx + 4),
    );
  });

  it('scales wall-impact shake by distance to eyePos and ignores impacts beyond 30 m', () => {
    const near = createFxSystem({ scene: new Scene(), makeCanvas: fakeCanvasFactory });
    near.spawnWallImpact(new Vector3(0, 0, 0), new Vector3(0, 0, 1), 1);
    expect(near.getShakeOffset().length()).toBeGreaterThan(0);

    const far = createFxSystem({ scene: new Scene(), makeCanvas: fakeCanvasFactory });
    far.update(0, 0, new Vector3(100, 0, 0));
    far.spawnWallImpact(new Vector3(0, 0, 0), new Vector3(0, 0, 1), 1);
    expect(far.getShakeOffset().length()).toBe(0);
  });

  it('expires the muzzle flash after 0.06 s of update without camera punch', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: fakeCanvasFactory });

    fx.spawnMuzzleFlash(new Vector3(0, 1.4, -1), new Vector3(0, 0, -1));
    expect(scene.children).toHaveLength(1);

    fx.update(0.05, 0.05, new Vector3());
    expect(scene.children).toHaveLength(1);

    fx.update(0.011, 0.011, new Vector3());
    expect(scene.children).toHaveLength(0);
    expect(fx.getPunchOffset().length()).toBe(0);
  });
});
