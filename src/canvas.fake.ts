import type { Canvas2DContextLike, CanvasFactory } from './canvas';

export const fakeCanvasFactory: CanvasFactory = (size: number) => {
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
