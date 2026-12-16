export interface GradientLike {
  addColorStop(offset: number, color: string): void;
}

export interface Canvas2DContextLike {
  fillStyle: string | GradientLike | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): GradientLike;
}

export interface CanvasLike {
  width: number;
  height: number;
  getContext(contextId: '2d'): Canvas2DContextLike | null;
}

export type CanvasFactory = (size: number) => CanvasLike;

export const createBrowserCanvas: CanvasFactory = (size: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
};

export function get2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D;
export function get2dContext(canvas: CanvasLike): Canvas2DContextLike;
export function get2dContext(
  canvas: HTMLCanvasElement | CanvasLike,
): CanvasRenderingContext2D | Canvas2DContextLike {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context is unavailable');
  }
  return ctx;
}
