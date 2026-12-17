import { availableCharacterModels } from 'virtual:character-models';
import type { AnimationClip, Group, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

export type CharacterRole = 'neo' | 'agent' | 'civilian';

export type MixamoBoneKey =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftArm'
  | 'leftForeArm'
  | 'rightArm'
  | 'rightForeArm'
  | 'leftUpLeg'
  | 'leftLeg'
  | 'rightUpLeg'
  | 'rightLeg';

export type MixamoBoneMap = Partial<Record<MixamoBoneKey, Object3D>>;

export interface LoadedCharacterAsset {
  role: CharacterRole;
  scene: Group;
  animations: AnimationClip[];
}

export interface CharacterAssetError {
  role: CharacterRole;
  message: string;
}

export interface CharacterAssetPack {
  models: Partial<Record<CharacterRole, LoadedCharacterAsset>>;
  errors: CharacterAssetError[];
}

type GltfLoadFn = (url: string) => Promise<{ scene: Group; animations: AnimationClip[] }>;

const ROLE_PATTERN = /^(neo|agent|civilian)(?:\.glb)?$/i;
const MIXAMO_PATTERN = /^mixamorig:?(.+)$/;
const MIXAMO_BONES: Record<string, MixamoBoneKey | undefined> = {
  Hips: 'hips',
  Spine: 'spine',
  Spine2: 'chest',
  Neck: 'neck',
  Head: 'head',
  LeftArm: 'leftArm',
  LeftForeArm: 'leftForeArm',
  RightArm: 'rightArm',
  RightForeArm: 'rightForeArm',
  LeftUpLeg: 'leftUpLeg',
  LeftLeg: 'leftLeg',
  RightUpLeg: 'rightUpLeg',
  RightLeg: 'rightLeg',
};

export function parseAvailableCharacterModels(
  entries: readonly string[],
): CharacterRole[] {
  const roles = new Set<CharacterRole>();
  for (const entry of entries) {
    const match = ROLE_PATTERN.exec(entry);
    if (match?.[1]) roles.add(match[1].toLowerCase() as CharacterRole);
  }
  return [...roles].sort();
}

export function hasCharacterModel(
  role: CharacterRole,
  entries: readonly string[] = availableCharacterModels,
): boolean {
  return parseAvailableCharacterModels(entries).includes(role);
}

export function resolveMixamoBoneMap(root: Object3D): MixamoBoneMap {
  const bones: MixamoBoneMap = {};
  root.traverse((node) => {
    const suffix = MIXAMO_PATTERN.exec(node.name)?.[1];
    const key = suffix ? MIXAMO_BONES[suffix] : undefined;
    if (key && !bones[key]) bones[key] = node;
  });
  return bones;
}

export function cloneLoadedCharacter(asset: LoadedCharacterAsset): {
  root: Object3D;
  bones: MixamoBoneMap;
  animations: AnimationClip[];
} {
  const root = clone(asset.scene);
  return { root, bones: resolveMixamoBoneMap(root), animations: asset.animations };
}

const defaultLoadGltf: GltfLoadFn = (url) => new GLTFLoader().loadAsync(url);

export async function loadCharacterAssets(
  entries: readonly string[] = availableCharacterModels,
  loadGltf: GltfLoadFn = defaultLoadGltf,
): Promise<CharacterAssetPack> {
  const pack: CharacterAssetPack = { models: {}, errors: [] };
  await Promise.all(
    parseAvailableCharacterModels(entries).map(async (role) => {
      try {
        const gltf = await loadGltf(`/models/${role}.glb`);
        pack.models[role] = { role, scene: gltf.scene, animations: gltf.animations };
      } catch (err) {
        pack.errors.push({
          role,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );
  return pack;
}
