import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  RepeatWrapping,
} from 'three';
import { mulberry32 } from './city-layout';

export interface DetailMaps {
  normalMap: DataTexture;
  roughnessMap: DataTexture;
}

export interface DetailMapOptions {
  seed: number;
  normalStrength: number;
  roughnessBase: number;
  roughnessRange: number;
}

function tiledTexture(data: Uint8Array, size: number): DataTexture {
  const tex = new DataTexture(data, size, size);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createDetailMaps(
  size: number,
  height: (x: number, y: number, noise: number) => number,
  options: DetailMapOptions,
): DetailMaps {
  const rng = mulberry32(options.seed);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      heights[y * size + x] = height(x, y, rng());
    }
  }

  const at = (x: number, y: number): number =>
    heights[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  const normals = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * options.normalStrength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * options.normalStrength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      normals[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      normals[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      normals[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      normals[i + 3] = 255;

      const rough = MathUtils.clamp(
        options.roughnessBase + (0.5 - at(x, y)) * options.roughnessRange,
        0,
        1,
      );
      const byte = Math.round(rough * 255);
      roughness[i] = byte;
      roughness[i + 1] = byte;
      roughness[i + 2] = byte;
      roughness[i + 3] = 255;
    }
  }

  return {
    normalMap: tiledTexture(normals, size),
    roughnessMap: tiledTexture(roughness, size),
  };
}
