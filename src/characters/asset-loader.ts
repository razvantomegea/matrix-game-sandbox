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

export const NEO_CLIP_NAMES = [
  'idle',
  'combat_idle',
  'walk',
  'run',
  'jab',
  'cross',
  'elbow',
  'hook',
  'kick_push',
  'kick_roundhouse',
  'guard',
  'parry',
  'fly_hover',
  'fly_fast',
] as const;
export type NeoClipName = (typeof NEO_CLIP_NAMES)[number];
export type NeoClips = Partial<Record<NeoClipName, AnimationClip>>;

export interface LoadedCharacterAsset {
  role: CharacterRole;
  scene: Group;
  animations: AnimationClip[];
  clips?: NeoClips;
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
const NEO_CLIP_PATTERN = /^neo\/anims\/([a-z_]+)\.glb$/i;
export const ROOT_POSITION_TRACK = /^(?:mixamorig\d*[:_]?)?Hips(?:_\d+)?\.position$/i;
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

function neoClipFiles(entries: readonly string[]) {
  return entries.flatMap((entry) => {
    const stem = NEO_CLIP_PATTERN.exec(entry)?.[1]?.toLowerCase();
    const name = NEO_CLIP_NAMES.find((known) => known === stem);
    return name ? [{ name, entry }] : [];
  });
}

export function parseNeoClipEntries(entries: readonly string[]): NeoClipName[] {
  return neoClipFiles(entries).map((file) => file.name);
}

/** Freezes the hips' horizontal travel; the vertical axis is Y, or Z under a Blender 90° X parent. */
export function stripRootMotion(clip: AnimationClip): AnimationClip {
  const stripped = clip.clone();
  for (const track of stripped.tracks) {
    if (!ROOT_POSITION_TRACK.test(track.name)) continue;
    const { values } = track;
    const stride = values.length / track.times.length;
    // Cubic-spline keys are (in-tangent, value, out-tangent) triples.
    const valueAt = stride === 9 ? 3 : 0;
    const first = [0, 1, 2].map((axis) => values[valueAt + axis] ?? 0);
    const magnitude = first.map(Math.abs);
    const vertical = magnitude.indexOf(Math.max(...magnitude));
    for (let i = 0; i < values.length; i += 3) {
      const isValue = i % stride === valueAt;
      for (const [axis, start] of first.entries()) {
        if (axis !== vertical) values[i + axis] = isValue ? start : 0;
      }
    }
  }
  return stripped;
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

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function loadNeoClips(
  entries: readonly string[],
  loadGltf: GltfLoadFn,
  errors: CharacterAssetError[],
): Promise<NeoClips> {
  const clips: NeoClips = {};
  await Promise.all(
    neoClipFiles(entries).map(async ({ name, entry }) => {
      try {
        const clip = (await loadGltf(`/models/${entry}`)).animations[0];
        if (!clip) throw new Error('file has no animation');
        clips[name] = stripRootMotion(clip);
      } catch (err) {
        errors.push({ role: 'neo', message: `clip ${name}: ${errorMessage(err)}` });
      }
    }),
  );
  return clips;
}

export async function loadCharacterAssets(
  entries: readonly string[] = availableCharacterModels,
  loadGltf: GltfLoadFn = defaultLoadGltf,
): Promise<CharacterAssetPack> {
  const pack: CharacterAssetPack = { models: {}, errors: [] };
  await Promise.all(
    parseAvailableCharacterModels(entries).map(async (role) => {
      try {
        const gltf = await loadGltf(`/models/${role}.glb`);
        const asset: LoadedCharacterAsset = {
          role,
          scene: gltf.scene,
          animations: gltf.animations,
        };
        if (role === 'neo') {
          const clips = await loadNeoClips(entries, loadGltf, pack.errors);
          if (Object.keys(clips).length > 0) asset.clips = clips;
        }
        pack.models[role] = asset;
      } catch (err) {
        pack.errors.push({ role, message: errorMessage(err) });
      }
    }),
  );
  return pack;
}
