import {
  BoxGeometry,
  type BufferGeometry,
  type Material,
  Mesh,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function mergeOrThrow(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('mergeGeometries returned null');
  return merged;
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

function finger(
  len: number,
  thick: number,
  x: number,
  y: number,
  z: number,
  curl: number,
): BufferGeometry {
  const mid = box(thick, len * 0.55, thick, x, y - len * 0.28, z);
  const tip = box(
    thick * 0.9,
    len * 0.4,
    thick * 0.9,
    x,
    y - len * 0.72 - curl * 0.02,
    z + curl,
  );
  return mergeOrThrow([mid, tip]);
}

function palm(side: -1 | 1): BufferGeometry {
  return mergeOrThrow([
    box(0.055, 0.08, 0.024, 0, -0.04, 0),
    new SphereGeometry(0.018, 8, 6).translate(side * -0.028, -0.02, 0.004),
  ]);
}

function openHand(side: -1 | 1): BufferGeometry {
  const s = side;
  return mergeOrThrow([
    palm(s),
    finger(0.055, 0.012, s * -0.02, -0.08, -0.004, 0),
    finger(0.06, 0.012, s * -0.006, -0.082, -0.002, 0),
    finger(0.058, 0.012, s * 0.01, -0.08, 0, 0),
    finger(0.05, 0.011, s * 0.024, -0.075, 0.002, 0),
    box(0.014, 0.04, 0.016, s * -0.034, -0.05, -0.01),
  ]);
}

function fistHand(side: -1 | 1): BufferGeometry {
  const s = side;
  return mergeOrThrow([
    palm(s),
    box(0.052, 0.045, 0.04, 0, -0.095, 0.01),
    box(0.016, 0.035, 0.018, s * -0.032, -0.06, -0.008),
    new SphereGeometry(0.022, 8, 6).translate(0, -0.1, 0.012),
  ]);
}

export interface HandMeshes {
  open: Mesh;
  fist: Mesh;
}

/** Two merged hand variants per side; toggle visibility by grip ≥ 0.5. */
export function createHandMeshes(side: -1 | 1, material: Material): HandMeshes {
  const open = new Mesh(openHand(side), material);
  open.castShadow = true;
  open.receiveShadow = true;
  open.position.set(0, -0.27, 0);
  open.visible = true;

  const fist = new Mesh(fistHand(side), material);
  fist.castShadow = true;
  fist.receiveShadow = true;
  fist.position.set(0, -0.27, 0);
  fist.visible = false;

  return { open, fist };
}
