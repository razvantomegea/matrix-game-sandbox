import {
  Color,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  type Texture,
  Vector2,
} from 'three';
import { createDetailMaps, type DetailMaps } from '../detail-maps';

export interface HumanoidMaterialSet {
  skin: MeshPhysicalMaterial;
  coat: MeshPhysicalMaterial;
  trouser: MeshPhysicalMaterial;
  shirt: MeshPhysicalMaterial;
  accent: MeshPhysicalMaterial;
  leather: MeshPhysicalMaterial;
  hair: MeshPhysicalMaterial;
  glasses: MeshPhysicalMaterial;
  all: MeshPhysicalMaterial[];
}

export interface CharacterMaterialLibrary {
  neo: HumanoidMaterialSet;
  kade: HumanoidMaterialSet;
  agent: HumanoidMaterialSet;
  civilianPresets: HumanoidMaterialSet[];
  setEnvironment(envMap: Texture | null, envIntensity: number): void;
}

interface Palette {
  skin: number;
  coat: number;
  trouser: number;
  shirt: number;
  accent: number;
  leather: number;
  hair: number;
}

interface DetailSet {
  pores: DetailMaps;
  weave: DetailMaps;
  grain: DetailMaps;
}

const TEXTURE_SIZE = 64;
const GLASSES_ENV_BOOST = 1.8;

const NEO_PALETTE: Palette = {
  skin: 0xd9a98a,
  coat: 0x0c0f0e,
  trouser: 0x0a0c0b,
  shirt: 0x1a1f1c,
  accent: 0x050505,
  leather: 0x0f1311,
  hair: 0x0b0907,
};

const KADE_PALETTE: Palette = {
  skin: 0xb9825f,
  coat: 0x9a3b24,
  trouser: 0x4a5560,
  shirt: 0xd8cfc0,
  accent: 0x2f7f86,
  leather: 0x5a3d2b,
  hair: 0xb8bcc0,
};

const AGENT_PALETTE: Palette = {
  skin: 0xd2a187,
  coat: 0x16181b,
  trouser: 0x16181b,
  shirt: 0xeceeea,
  accent: 0x0b0c0d,
  leather: 0x0a0a0a,
  hair: 0x2a2018,
};

const CIVILIAN_PALETTES: Palette[] = [
  {
    skin: 0xf1c9a5,
    coat: 0x1f2a3d,
    trouser: 0x1f2a3d,
    shirt: 0xe8e8e4,
    accent: 0x7a1f2b,
    leather: 0x24180f,
    hair: 0x1a1410,
  },
  {
    skin: 0xb98260,
    coat: 0x2c2f33,
    trouser: 0x2c2f33,
    shirt: 0xcfd8e3,
    accent: 0x1f4d3a,
    leather: 0x1a1a1a,
    hair: 0x0b0907,
  },
  {
    skin: 0xe6b895,
    coat: 0xa07a4c,
    trouser: 0x2b2b2b,
    shirt: 0xf1ede4,
    accent: 0x8a8a8a,
    leather: 0x3b2a1c,
    hair: 0x7a5a32,
  },
  {
    skin: 0x8d5a3b,
    coat: 0x555b60,
    trouser: 0x1a1f2b,
    shirt: 0xd0d0d0,
    accent: 0x6a2a2a,
    leather: 0x1a1410,
    hair: 0x8f8f8f,
  },
  {
    skin: 0xd9a98a,
    coat: 0x4b5236,
    trouser: 0x2d4157,
    shirt: 0xb7b7b7,
    accent: 0xc2a15a,
    leather: 0x3b2a1c,
    hair: 0x3b2a1c,
  },
  {
    skin: 0x6b4328,
    coat: 0x3a4a63,
    trouser: 0x1c1c1e,
    shirt: 0xe0b04b,
    accent: 0x222222,
    leather: 0x1a1a1a,
    hair: 0x5a2d1c,
  },
];

export const CIVILIAN_PRESET_COUNT = CIVILIAN_PALETTES.length;

function createDetailSet(seed: number): DetailSet {
  return {
    pores: createDetailMaps(
      TEXTURE_SIZE,
      (_x, _y, n) => (n < 0.1 ? 0.15 : 0.6 + (n - 0.5) * 0.3),
      { seed, normalStrength: 2.2, roughnessBase: 0.95, roughnessRange: 0.3 },
    ),
    weave: createDetailMaps(
      TEXTURE_SIZE,
      (x, y, n) =>
        0.5 +
        0.28 * Math.sin((x * Math.PI) / 2) * Math.sin((y * Math.PI) / 2) +
        (n - 0.5) * 0.12,
      { seed: seed + 1, normalStrength: 1.6, roughnessBase: 0.95, roughnessRange: 0.25 },
    ),
    grain: createDetailMaps(TEXTURE_SIZE, (_x, _y, n) => 0.5 + (n - 0.5) * 0.6, {
      seed: seed + 2,
      normalStrength: 1.4,
      roughnessBase: 0.95,
      roughnessRange: 0.35,
    }),
  };
}

function createMaterialSet(detail: DetailSet, palette: Palette): HumanoidMaterialSet {
  const fabric = (color: number): MeshPhysicalMaterial =>
    new MeshPhysicalMaterial({
      color,
      roughness: 0.78,
      sheen: 0.22,
      sheenRoughness: 0.82,
      sheenColor: new Color(color).lerp(new Color(0xffffff), 0.5),
      normalMap: detail.weave.normalMap,
      normalScale: new Vector2(0.6, 0.6),
      roughnessMap: detail.weave.roughnessMap,
    });

  const skin = new MeshPhysicalMaterial({
    color: palette.skin,
    roughness: 0.58,
    ior: 1.42,
    sheen: 0.35,
    sheenColor: new Color(0xd89b7c),
    sheenRoughness: 0.65,
    normalMap: detail.pores.normalMap,
    normalScale: new Vector2(0.35, 0.35),
    roughnessMap: detail.pores.roughnessMap,
  });
  const leather = new MeshPhysicalMaterial({
    color: palette.leather,
    roughness: 0.36,
    clearcoat: 0.28,
    clearcoatRoughness: 0.3,
    normalMap: detail.grain.normalMap,
    normalScale: new Vector2(0.4, 0.4),
    roughnessMap: detail.grain.roughnessMap,
  });
  const hair = new MeshPhysicalMaterial({ color: palette.hair, roughness: 0.52 });
  const glasses = new MeshPhysicalMaterial({
    color: 0x050706,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  const coat = fabric(palette.coat);
  const trouser = fabric(palette.trouser);
  const shirt = fabric(palette.shirt);
  const accent = fabric(palette.accent);

  return {
    skin,
    coat,
    trouser,
    shirt,
    accent,
    leather,
    hair,
    glasses,
    all: [skin, coat, trouser, shirt, accent, leather, hair, glasses],
  };
}

function applyNeoMaterialOverrides(set: HumanoidMaterialSet): void {
  set.coat.sheen = 0.45;
  set.coat.sheenRoughness = 0.65;
  set.coat.sheenColor.setHex(0x5b6770);
  set.trouser.sheen = 0.45;
  set.trouser.sheenRoughness = 0.65;
  set.trouser.sheenColor.setHex(0x5b6770);
  set.skin.roughness = 0.62;
  set.skin.clearcoat = 0;
  set.glasses.metalness = 0.9;
  set.glasses.roughness = 0.05;
  set.glasses.clearcoat = 1;
}

export function createCharacterMaterialLibrary(seed = 1): CharacterMaterialLibrary {
  const detail = createDetailSet(seed);
  const neo = createMaterialSet(detail, NEO_PALETTE);
  applyNeoMaterialOverrides(neo);
  const kade = createMaterialSet(detail, KADE_PALETTE);
  const agent = createMaterialSet(detail, AGENT_PALETTE);
  const civilianPresets = CIVILIAN_PALETTES.map((palette) =>
    createMaterialSet(detail, palette),
  );

  function setEnvironment(envMap: Texture | null, envIntensity: number): void {
    for (const set of [neo, kade, agent, ...civilianPresets]) {
      set.glasses.envMap = envMap;
      set.glasses.envMapIntensity = GLASSES_ENV_BOOST * envIntensity;
    }
  }

  return { neo, kade, agent, civilianPresets, setEnvironment };
}

export function upgradeLoadedModelMaterials(
  root: Object3D,
  envMap: Texture | null,
  envIntensity: number,
): Material[] {
  const upgraded = new Set<Material>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    const materials: Material[] = Array.isArray(node.material)
      ? node.material
      : [node.material];
    for (const material of materials) {
      if (material instanceof MeshStandardMaterial) {
        material.envMap = envMap;
        material.envMapIntensity = envIntensity;
      }
      upgraded.add(material);
    }
  });
  return [...upgraded];
}
