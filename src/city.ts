import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { Box } from './collision';
import { CITY } from './config';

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

export interface CityBuildResult {
  group: Group;
  boxes: Box[];
  buildingMeshCount: number;
}

const defaultCanvasFactory: CanvasFactory = (size: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
};

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTiledTexture(
  canvas: CanvasLike,
  repeatX: number,
  repeatY: number,
  srgb: boolean,
): CanvasTexture<CanvasLike> {
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) {
    tex.colorSpace = SRGBColorSpace;
  }
  return tex;
}

function createWindowsTextures(
  makeCanvas: CanvasFactory,
  rng: () => number,
): { map: CanvasTexture<CanvasLike>; emissiveMap: CanvasTexture<CanvasLike> } {
  const size = 512;
  const colorCanvas = makeCanvas(size);
  const emissiveCanvas = makeCanvas(size);
  const cCtx = colorCanvas.getContext('2d');
  const eCtx = emissiveCanvas.getContext('2d');

  if (cCtx && eCtx) {
    cCtx.fillStyle = '#0b130e';
    cCtx.fillRect(0, 0, size, size);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, size, size);

    const cols = 16;
    const rows = 32;
    const cellW = size / cols;
    const cellH = size / rows;

    for (let r = 0; r < rows; r += 1) {
      const floorLitBias = rng() * 0.45;
      for (let c = 0; c < cols; c += 1) {
        const x = c * cellW + 3;
        const y = r * cellH + 3;
        const w = cellW - 6;
        const h = cellH - 5;
        const roll = rng();

        if (roll < 0.16 + floorLitBias) {
          const palette = roll < 0.08 ? '#c7ffe0' : roll < 0.24 ? '#69e89f' : '#2a6b46';
          cCtx.fillStyle = palette;
          cCtx.fillRect(x, y, w, h);
          eCtx.fillStyle = palette;
          eCtx.fillRect(x, y, w, h);
        } else {
          cCtx.fillStyle = '#101d15';
          cCtx.fillRect(x, y, w, h);
        }
      }
    }
  }

  return {
    map: makeTiledTexture(colorCanvas, 2, 6, true),
    emissiveMap: makeTiledTexture(emissiveCanvas, 2, 6, true),
  };
}

function createAsphaltTextures(
  makeCanvas: CanvasFactory,
  rng: () => number,
): { map: CanvasTexture<CanvasLike>; roughnessMap: CanvasTexture<CanvasLike> } {
  const size = 512;
  const colorCanvas = makeCanvas(size);
  const roughCanvas = makeCanvas(size);
  const cCtx = colorCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  if (cCtx && rCtx) {
    cCtx.fillStyle = '#0c100d';
    cCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#b4b4b4';
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 900; i += 1) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      const shade = 10 + Math.floor(rng() * 18);
      cCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 1})`;
      cCtx.fillRect(x, y, 2, 2);
    }

    for (let p = 0; p < 22; p += 1) {
      const px = rng() * size;
      const py = rng() * size;
      const radius = 28 + rng() * 68;
      const grad = rCtx.createRadialGradient(px, py, radius * 0.1, px, py, radius);
      grad.addColorStop(0, '#121212');
      grad.addColorStop(0.65, '#2b2b2b');
      grad.addColorStop(1, 'rgba(180,180,180,0)');
      rCtx.fillStyle = grad;
      rCtx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
    }
  }

  const span = CITY.blocksX * 2;
  return {
    map: makeTiledTexture(colorCanvas, span, span, true),
    roughnessMap: makeTiledTexture(roughCanvas, span, span, false),
  };
}

function createConcreteTexture(
  makeCanvas: CanvasFactory,
  rng: () => number,
): CanvasTexture<CanvasLike> {
  const size = 512;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#242e27';
    ctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 16) {
      ctx.fillStyle = y % 64 === 0 ? '#18201a' : '#2b372f';
      ctx.fillRect(0, y, size, 2);
    }

    for (let i = 0; i < 700; i += 1) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      ctx.fillStyle = rng() > 0.5 ? '#313f36' : '#1b241e';
      ctx.fillRect(x, y, 3, 3);
    }
  }

  return makeTiledTexture(canvas, 2, 4, true);
}

interface TransformSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY?: number;
  colorHex?: number;
}

function populateInstanced(mesh: InstancedMesh, specs: TransformSpec[]): InstancedMesh {
  const matrix = new Matrix4();
  const pos = new Vector3();
  const quat = new Quaternion();
  const scale = new Vector3();
  const yAxis = new Vector3(0, 1, 0);
  const color = new Color();

  for (let i = 0; i < specs.length; i += 1) {
    const item = specs[i];
    if (!item) continue;
    pos.set(item.x, item.y, item.z);
    quat.setFromAxisAngle(yAxis, item.rotY ?? 0);
    scale.set(item.sx, item.sy, item.sz);
    matrix.compose(pos, quat, scale);
    mesh.setMatrixAt(i, matrix);
    if (item.colorHex !== undefined) {
      color.setHex(item.colorHex);
      mesh.setColorAt(i, color);
    }
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  return mesh;
}

export function buildCity(
  makeCanvas: CanvasFactory = defaultCanvasFactory,
): CityBuildResult {
  const rng = mulberry32(CITY.seed);
  const group = new Group();
  const boxes: Box[] = [];

  const archetypes: [TransformSpec[], TransformSpec[], TransformSpec[]] = [[], [], []];
  const hvacs: TransformSpec[] = [];
  const waterTowers: TransformSpec[] = [];
  const antennas: TransformSpec[] = [];
  const lampPoles: TransformSpec[] = [];
  const lampHeads: TransformSpec[] = [];
  const neonSigns: TransformSpec[] = [];

  const pitch = CITY.blockSize + CITY.streetWidth;
  const halfBlocksX = CITY.blocksX / 2;
  const halfBlocksZ = CITY.blocksZ / 2;

  for (let bx = 0; bx < CITY.blocksX; bx += 1) {
    const blockMinX = (bx - halfBlocksX) * pitch + CITY.streetWidth / 2;
    for (let bz = 0; bz < CITY.blocksZ; bz += 1) {
      const blockMinZ = (bz - halfBlocksZ) * pitch + CITY.streetWidth / 2;

      // Streetlamps on two corners per block
      lampPoles.push(
        { x: blockMinX - 1.5, y: 0, z: blockMinZ - 1.5, sx: 1, sy: 1, sz: 1 },
        {
          x: blockMinX + CITY.blockSize + 1.5,
          y: 0,
          z: blockMinZ + CITY.blockSize + 1.5,
          sx: 1,
          sy: 1,
          sz: 1,
        },
      );
      lampHeads.push(
        { x: blockMinX - 1.5, y: 7.2, z: blockMinZ - 1.5, sx: 1, sy: 1, sz: 1 },
        {
          x: blockMinX + CITY.blockSize + 1.5,
          y: 7.2,
          z: blockMinZ + CITY.blockSize + 1.5,
          sx: 1,
          sy: 1,
          sz: 1,
        },
      );

      const distFromCenter = Math.hypot(bx - halfBlocksX + 0.5, bz - halfBlocksZ + 0.5);
      const downtownBoost = Math.max(0.25, 1 - distFromCenter / (CITY.blocksX * 0.65));

      const layoutRoll = rng();
      const lots: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];

      if (layoutRoll < 0.25) {
        const inset = 2 + rng() * 4;
        lots.push({
          minX: blockMinX + inset,
          maxX: blockMinX + CITY.blockSize - inset,
          minZ: blockMinZ + inset,
          maxZ: blockMinZ + CITY.blockSize - inset,
        });
      } else if (layoutRoll < 0.55) {
        const midX = blockMinX + CITY.blockSize / 2;
        lots.push(
          {
            minX: blockMinX + 2,
            maxX: midX - 2,
            minZ: blockMinZ + 3,
            maxZ: blockMinZ + CITY.blockSize - 3,
          },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: blockMinZ + 3,
            maxZ: blockMinZ + CITY.blockSize - 3,
          },
        );
      } else {
        const midX = blockMinX + CITY.blockSize / 2;
        const midZ = blockMinZ + CITY.blockSize / 2;
        lots.push(
          { minX: blockMinX + 2, maxX: midX - 2, minZ: blockMinZ + 2, maxZ: midZ - 2 },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: blockMinZ + 2,
            maxZ: midZ - 2,
          },
          {
            minX: blockMinX + 2,
            maxX: midX - 2,
            minZ: midZ + 2,
            maxZ: blockMinZ + CITY.blockSize - 2,
          },
          {
            minX: midX + 2,
            maxX: blockMinX + CITY.blockSize - 2,
            minZ: midZ + 2,
            maxZ: blockMinZ + CITY.blockSize - 2,
          },
        );
      }

      for (const lot of lots) {
        const rawW = lot.maxX - lot.minX - rng() * 4;
        const rawD = lot.maxZ - lot.minZ - rng() * 4;
        const w = Math.max(CITY.minFootprint, rawW);
        const d = Math.max(CITY.minFootprint, rawD);
        const cx = (lot.minX + lot.maxX) / 2;
        const cz = (lot.minZ + lot.maxZ) / 2;

        const heightFactor = rng() ** 1.35 * (0.45 + 0.55 * downtownBoost);
        const h = Math.round(
          CITY.minH + Math.min(1, heightFactor) * (CITY.maxH - CITY.minH),
        );

        const box: Box = {
          minX: cx - w / 2,
          maxX: cx + w / 2,
          minZ: cz - d / 2,
          maxZ: cz + d / 2,
          height: h,
        };
        boxes.push(box);

        const archetypeIdx: 0 | 1 | 2 = h > 155 ? 0 : h > 85 ? 1 : 2;
        archetypes[archetypeIdx].push({
          x: cx,
          y: 0,
          z: cz,
          sx: w,
          sy: h,
          sz: d,
        });

        // Rooftop props
        hvacs.push({
          x: cx + (rng() - 0.5) * (w * 0.45),
          y: h,
          z: cz + (rng() - 0.5) * (d * 0.45),
          sx: 2.8 + rng() * 2.2,
          sy: 1.6 + rng() * 1.1,
          sz: 2.4 + rng() * 2.0,
        });

        if (archetypeIdx === 2 && rng() < 0.45) {
          waterTowers.push({
            x: cx - w * 0.22,
            y: h,
            z: cz - d * 0.22,
            sx: 1,
            sy: 1,
            sz: 1,
          });
        }

        if (h > 130 && rng() < 0.55) {
          antennas.push({
            x: cx,
            y: h,
            z: cz,
            sx: 1,
            sy: 14 + rng() * 16,
            sz: 1,
          });
        }

        if (rng() < 0.14) {
          const signColors = [0x39ff88, 0x7affc6, 0x1ee69f];
          const chosen = signColors[Math.floor(rng() * signColors.length)] ?? 0x39ff88;
          neonSigns.push({
            x: box.minX - 0.12,
            y: Math.min(h - 10, 14 + rng() * 18),
            z: cz,
            sx: 0.15,
            sy: 7 + rng() * 6,
            sz: 2.4,
            colorHex: chosen,
          });
        }
      }
    }
  }

  const windowsTex = createWindowsTextures(makeCanvas, rng);
  const asphaltTex = createAsphaltTextures(makeCanvas, rng);
  const concreteTex = createConcreteTexture(makeCanvas, rng);

  // Wet asphalt ground plane
  const citySpan = pitch * (CITY.blocksX + 4);
  const groundGeom = new PlaneGeometry(citySpan, citySpan);
  groundGeom.rotateX(-Math.PI / 2);
  const groundMat = new MeshStandardMaterial({
    map: asphaltTex.map,
    roughnessMap: asphaltTex.roughnessMap,
    roughness: 0.85,
    metalness: 0.18,
    color: 0x141d17,
  });
  const groundMesh = new Mesh(groundGeom, groundMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Unit box shifted so y=0 is the base
  const unitBox = new BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);

  const buildingMaterials: [
    MeshStandardMaterial,
    MeshStandardMaterial,
    MeshStandardMaterial,
  ] = [
    new MeshStandardMaterial({
      color: 0x12241b,
      map: windowsTex.map,
      emissive: new Color(0x4dff98),
      emissiveMap: windowsTex.emissiveMap,
      emissiveIntensity: 0.75,
      roughness: 0.22,
      metalness: 0.72,
    }),
    new MeshStandardMaterial({
      color: 0x26332a,
      map: concreteTex,
      emissive: new Color(0x7dffc0),
      emissiveMap: windowsTex.emissiveMap,
      emissiveIntensity: 0.5,
      roughness: 0.62,
      metalness: 0.22,
    }),
    new MeshStandardMaterial({
      color: 0x1b241d,
      map: concreteTex,
      emissive: new Color(0x52d68a),
      emissiveMap: windowsTex.emissiveMap,
      emissiveIntensity: 0.4,
      roughness: 0.82,
      metalness: 0.1,
    }),
  ];

  let buildingMeshCount = 0;
  for (let a = 0; a < 3; a += 1) {
    const specs = archetypes[a];
    const mat = buildingMaterials[a];
    if (!specs || !mat || specs.length === 0) continue;
    const instanced = new InstancedMesh(unitBox, mat, specs.length);
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    instanced.userData.role = 'building';
    populateInstanced(instanced, specs);
    group.add(instanced);
    buildingMeshCount += 1;
  }

  const propMat = new MeshStandardMaterial({
    color: 0x222c25,
    map: concreteTex,
    roughness: 0.78,
    metalness: 0.3,
  });

  if (hvacs.length > 0) {
    const hvacMesh = populateInstanced(
      new InstancedMesh(unitBox, propMat, hvacs.length),
      hvacs,
    );
    hvacMesh.castShadow = true;
    hvacMesh.receiveShadow = true;
    group.add(hvacMesh);
  }

  if (waterTowers.length > 0) {
    const towerGeom = new CylinderGeometry(1.4, 1.55, 3.2, 10);
    towerGeom.translate(0, 2.0, 0);
    const towerMesh = populateInstanced(
      new InstancedMesh(towerGeom, propMat, waterTowers.length),
      waterTowers,
    );
    towerMesh.castShadow = true;
    group.add(towerMesh);
  }

  if (antennas.length > 0) {
    const antennaGeom = new CylinderGeometry(0.06, 0.22, 1, 6);
    antennaGeom.translate(0, 0.5, 0);
    const antennaMesh = populateInstanced(
      new InstancedMesh(antennaGeom, propMat, antennas.length),
      antennas,
    );
    group.add(antennaMesh);
  }

  if (lampPoles.length > 0) {
    const poleGeom = new CylinderGeometry(0.08, 0.12, 7.2, 6);
    poleGeom.translate(0, 3.6, 0);
    const poleMesh = populateInstanced(
      new InstancedMesh(poleGeom, propMat, lampPoles.length),
      lampPoles,
    );
    group.add(poleMesh);

    const headGeom = new BoxGeometry(0.7, 0.2, 0.35);
    const headMat = new MeshBasicMaterial({ color: 0xbaffd8 });
    const headMesh = populateInstanced(
      new InstancedMesh(headGeom, headMat, lampHeads.length),
      lampHeads,
    );
    group.add(headMesh);
  }

  if (neonSigns.length > 0) {
    const signMat = new MeshBasicMaterial({ color: 0xffffff });
    const signMesh = populateInstanced(
      new InstancedMesh(unitBox, signMat, neonSigns.length),
      neonSigns,
    );
    group.add(signMesh);
  }

  return { group, boxes, buildingMeshCount };
}
