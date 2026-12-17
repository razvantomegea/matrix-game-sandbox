import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
} from 'three';
import {
  type CanvasFactory,
  type CanvasLike,
  createBrowserCanvas,
  get2dContext,
} from './canvas';
import {
  generateCityLayout,
  LAMP_HEIGHT,
  mulberry32,
  type TransformSpec,
} from './city-layout';
import type { Box } from './collision';
import { ATMOSPHERE, CITY } from './config';
import { createDetailMaps, type DetailMaps } from './detail-maps';

export interface CityEnvironmentUpdate {
  dayBlend: number;
  wetness: number;
  envMap?: Texture | null;
  envIntensity?: number;
}

export interface CityBuildResult {
  group: Group;
  boxes: Box[];
  buildingMeshCount: number;
  setEnvironmentState(env: CityEnvironmentUpdate): void;
}

const DETAIL_SIZE = 128;
const NIGHT_WINDOW_EMISSIVE = [0.75, 0.5, 0.4] as const;
const DAY_WINDOW_SCALE = 0.06;
const LAMP_POOL_OPACITY = 0.26;
const LAMP_NIGHT = new Color(0xbaffd8);
const LAMP_DAY = new Color(0x38403c);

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
  const cCtx = get2dContext(colorCanvas);
  const eCtx = get2dContext(emissiveCanvas);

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
  const cCtx = get2dContext(colorCanvas);
  const rCtx = get2dContext(roughCanvas);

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

  const repeatX = CITY.blocksX * 2;
  const repeatZ = CITY.blocksZ * 2;
  return {
    map: makeTiledTexture(colorCanvas, repeatX, repeatZ, true),
    roughnessMap: makeTiledTexture(roughCanvas, repeatX, repeatZ, false),
  };
}

function createConcreteTexture(
  makeCanvas: CanvasFactory,
  rng: () => number,
): CanvasTexture<CanvasLike> {
  const size = 512;
  const canvas = makeCanvas(size);
  const ctx = get2dContext(canvas);

  ctx.fillStyle = '#242e27';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 32) {
    ctx.fillStyle = '#2b372f';
    ctx.fillRect(x, 0, 8, size);
    ctx.fillStyle = '#18201a';
    ctx.fillRect(x + 24, 0, 8, size);
  }

  for (let i = 0; i < 700; i += 1) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    ctx.fillStyle = rng() > 0.5 ? '#313f36' : '#1b241e';
    ctx.fillRect(x, y, 3, 3);
  }

  return makeTiledTexture(canvas, 2, 4, true);
}

function createBrickTexture(
  makeCanvas: CanvasFactory,
  rng: () => number,
): CanvasTexture<CanvasLike> {
  const size = 512;
  const canvas = makeCanvas(size);
  const ctx = get2dContext(canvas);
  const shades = ['#2c3a30', '#27342b', '#33423a'];

  ctx.fillStyle = '#141b16';
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < 32; row += 1) {
    const offset = row % 2 === 0 ? 0 : 16;
    for (let col = 0; col <= 16; col += 1) {
      ctx.fillStyle = shades[Math.floor(rng() * shades.length)] ?? '#2c3a30';
      ctx.fillRect(col * 32 - offset + 1, row * 16 + 1, 30, 14);
    }
  }

  return makeTiledTexture(canvas, 2, 4, true);
}

function pairedMaps(
  seed: number,
  repeatX: number,
  repeatY: number,
  height: (x: number, y: number, noise: number) => number,
  normalStrength: number,
  roughnessBase: number,
  roughnessRange: number,
): DetailMaps {
  const maps = createDetailMaps(DETAIL_SIZE, height, {
    seed,
    normalStrength,
    roughnessBase,
    roughnessRange,
  });
  maps.normalMap.repeat.set(repeatX, repeatY);
  maps.roughnessMap.repeat.set(repeatX, repeatY);
  return maps;
}

function createCityDetailMaps(): {
  glass: DetailMaps;
  concrete: DetailMaps;
  brick: DetailMaps;
  asphalt: DetailMaps;
} {
  const seed = CITY.seed;
  return {
    glass: pairedMaps(
      seed + 1,
      2,
      6,
      (x, y, n) => (x % 8 < 1 || y % 4 < 1 ? 0.25 : 0.75 + n * 0.05),
      3,
      0.7,
      0.8,
    ),
    concrete: pairedMaps(
      seed + 2,
      2,
      4,
      (x, _y, n) => 0.5 + 0.45 * Math.sin((x * 2 * Math.PI) / 8) + (n - 0.5) * 0.1,
      1.2,
      0.9,
      0.3,
    ),
    brick: pairedMaps(
      seed + 3,
      2,
      4,
      (x, y, n) => {
        const row = Math.floor(y / 4);
        const bx = (x + (row % 2 === 0 ? 0 : 4)) % 8;
        return bx < 1 || y % 4 < 1 ? 0.1 : 0.7 + (n - 0.5) * 0.2;
      },
      2.5,
      0.9,
      0.3,
    ),
    asphalt: pairedMaps(
      seed + 4,
      CITY.blocksX * 2,
      CITY.blocksZ * 2,
      (x, y, n) =>
        (x + 2 * y) % 53 === 0 || (3 * x - y + 2048) % 71 === 0
          ? 0.05
          : 0.5 + (n - 0.5) * 0.5,
      2,
      0.9,
      0.2,
    ),
  };
}

function createLampPoolTexture(makeCanvas: CanvasFactory): CanvasTexture<CanvasLike> {
  const size = 128;
  const canvas = makeCanvas(size);
  const ctx = get2dContext(canvas);
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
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
  makeCanvas: CanvasFactory = createBrowserCanvas,
): CityBuildResult {
  const rng = mulberry32(CITY.seed);
  const layout = generateCityLayout(rng);
  const group = new Group();

  const windowsTex = createWindowsTextures(makeCanvas, rng);
  const asphaltTex = createAsphaltTextures(makeCanvas, rng);
  const concreteTex = createConcreteTexture(makeCanvas, rng);
  const brickTex = createBrickTexture(makeCanvas, rng);
  const poolTex = createLampPoolTexture(makeCanvas);
  const detail = createCityDetailMaps();

  const pitch = CITY.blockSize + CITY.streetWidth;
  const citySpanX = pitch * (CITY.blocksX + 4);
  const citySpanZ = pitch * (CITY.blocksZ + 4);
  const groundGeom = new PlaneGeometry(citySpanX, citySpanZ);
  groundGeom.rotateX(-Math.PI / 2);
  const groundMat = new MeshPhysicalMaterial({
    map: asphaltTex.map,
    normalMap: detail.asphalt.normalMap,
    roughnessMap: asphaltTex.roughnessMap,
    roughness: 0.85,
    metalness: 0.18,
    color: 0x141d17,
    clearcoatRoughness: 0.14,
  });
  const groundMesh = new Mesh(groundGeom, groundMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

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
      emissiveIntensity: NIGHT_WINDOW_EMISSIVE[0],
      normalMap: detail.glass.normalMap,
      normalScale: new Vector2(0.8, 0.8),
      roughnessMap: detail.glass.roughnessMap,
      roughness: 0.22,
      metalness: 0.72,
    }),
    new MeshStandardMaterial({
      color: 0x26332a,
      map: concreteTex,
      emissive: new Color(0x7dffc0),
      emissiveMap: windowsTex.emissiveMap,
      emissiveIntensity: NIGHT_WINDOW_EMISSIVE[1],
      normalMap: detail.concrete.normalMap,
      roughnessMap: detail.concrete.roughnessMap,
      roughness: 0.62,
      metalness: 0.22,
    }),
    new MeshStandardMaterial({
      color: 0x1b241d,
      map: brickTex,
      emissive: new Color(0x52d68a),
      emissiveMap: windowsTex.emissiveMap,
      emissiveIntensity: NIGHT_WINDOW_EMISSIVE[2],
      normalMap: detail.brick.normalMap,
      roughnessMap: detail.brick.roughnessMap,
      roughness: 0.82,
      metalness: 0.1,
    }),
  ];

  let buildingMeshCount = 0;
  for (let a = 0; a < 3; a += 1) {
    const specs = layout.archetypes[a];
    const mat = buildingMaterials[a];
    if (!specs || !mat || specs.length === 0) continue;
    const instanced = new InstancedMesh(unitBox, mat, specs.length);
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    populateInstanced(instanced, specs);
    group.add(instanced);
    buildingMeshCount += 1;
  }

  const headMat = new MeshBasicMaterial({ color: LAMP_NIGHT });
  const signMat = new MeshBasicMaterial({ color: 0xffffff });
  const poolMat = new MeshBasicMaterial({
    map: poolTex,
    color: LAMP_NIGHT,
    transparent: true,
    opacity: LAMP_POOL_OPACITY,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  let lampPools: InstancedMesh | null = null;

  const propMat = new MeshStandardMaterial({
    color: 0x222c25,
    map: concreteTex,
    roughness: 0.78,
    metalness: 0.3,
  });

  if (layout.hvacs.length > 0) {
    const hvacMesh = populateInstanced(
      new InstancedMesh(unitBox, propMat, layout.hvacs.length),
      layout.hvacs,
    );
    hvacMesh.castShadow = true;
    hvacMesh.receiveShadow = true;
    group.add(hvacMesh);
  }

  if (layout.waterTowers.length > 0) {
    const towerGeom = new CylinderGeometry(1.4, 1.55, 3.2, 10);
    towerGeom.translate(0, 2.0, 0);
    const towerMesh = populateInstanced(
      new InstancedMesh(towerGeom, propMat, layout.waterTowers.length),
      layout.waterTowers,
    );
    towerMesh.castShadow = true;
    group.add(towerMesh);
  }

  if (layout.antennas.length > 0) {
    const antennaGeom = new CylinderGeometry(0.06, 0.22, 1, 6);
    antennaGeom.translate(0, 0.5, 0);
    const antennaMesh = populateInstanced(
      new InstancedMesh(antennaGeom, propMat, layout.antennas.length),
      layout.antennas,
    );
    group.add(antennaMesh);
  }

  if (layout.lampPoles.length > 0) {
    const poleGeom = new CylinderGeometry(0.08, 0.12, LAMP_HEIGHT, 6);
    poleGeom.translate(0, LAMP_HEIGHT / 2, 0);
    const poleMesh = populateInstanced(
      new InstancedMesh(poleGeom, propMat, layout.lampPoles.length),
      layout.lampPoles,
    );
    group.add(poleMesh);

    const headGeom = new BoxGeometry(0.7, 0.2, 0.35);
    const headMesh = populateInstanced(
      new InstancedMesh(headGeom, headMat, layout.lampHeads.length),
      layout.lampHeads,
    );
    group.add(headMesh);

    const poolGeom = new PlaneGeometry(10, 10);
    poolGeom.rotateX(-Math.PI / 2);
    lampPools = populateInstanced(
      new InstancedMesh(poolGeom, poolMat, layout.lampHeads.length),
      layout.lampHeads.map((head) => ({ ...head, y: 0.06 })),
    );
    group.add(lampPools);
  }

  if (layout.neonSigns.length > 0) {
    const signMesh = populateInstanced(
      new InstancedMesh(unitBox, signMat, layout.neonSigns.length),
      layout.neonSigns,
    );
    group.add(signMesh);
  }

  function setEnvironmentState({
    dayBlend,
    wetness,
    envMap = null,
    envIntensity = ATMOSPHERE.nightEnvIntensity,
  }: CityEnvironmentUpdate): void {
    const windowScale = MathUtils.lerp(1, DAY_WINDOW_SCALE, dayBlend);
    buildingMaterials.forEach((material, i) => {
      material.emissiveIntensity = (NIGHT_WINDOW_EMISSIVE[i] ?? 0.5) * windowScale;
    });
    headMat.color.copy(LAMP_NIGHT).lerp(LAMP_DAY, dayBlend);
    signMat.color.setScalar(MathUtils.lerp(1, 0.12, dayBlend));
    poolMat.opacity = LAMP_POOL_OPACITY * (1 - dayBlend);
    if (lampPools) lampPools.visible = dayBlend < 0.98;

    buildingMaterials[0].envMap = envMap;
    buildingMaterials[0].envMapIntensity = 1.35 * envIntensity;
    groundMat.envMap = envMap;
    groundMat.envMapIntensity = MathUtils.lerp(0.22, 1.25, wetness) * envIntensity;
    groundMat.roughness = MathUtils.lerp(0.92, 0.42, wetness);
    groundMat.clearcoat = MathUtils.lerp(0, 0.65, wetness);
    groundMat.normalScale.setScalar(MathUtils.lerp(1, 0.45, wetness));
    propMat.roughness = MathUtils.lerp(0.86, 0.54, wetness);
  }

  setEnvironmentState({ dayBlend: 0, wetness: 1 });

  return { group, boxes: layout.boxes, buildingMeshCount, setEnvironmentState };
}
