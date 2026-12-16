import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Canvas2DContextLike, CanvasFactory } from './city';
import { FX } from './config';
import { createFxSystem } from './fx';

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

describe('createFxSystem', () => {
  it('caps crater decals at FX.maxDecals (20 dives -> 16 decals remain, FIFO)', () => {
    const scene = new Scene();
    const fx = createFxSystem({ scene, makeCanvas: stubCanvasFactory });

    for (let i = 0; i < 20; i += 1) {
      fx.onEvent({
        type: 'impact',
        pos: new Vector3(i * 5, 0, 0),
        strength: 1.5,
      });
    }

    expect(fx.getDecalCount()).toBe(FX.maxDecals);
    expect(fx.getShakeOffset().length()).toBeGreaterThan(0);

    fx.update(0.7, 0.7);
    expect(fx.getDecalCount()).toBe(FX.maxDecals);
  });
});
