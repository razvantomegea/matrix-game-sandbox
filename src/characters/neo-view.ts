import { Group, Mesh, type Texture, Vector3 } from 'three';
import { CODE_VISION } from '../config';
import type { LoadedCharacterAsset } from './asset-loader';
import {
  createHumanoidActor,
  type HumanoidActor,
  type HumanoidPoseInput,
} from './human-rig';
import type { HumanoidMaterialSet } from './materials';

const ZERO = new Vector3();

export interface NeoView {
  /** Parent of the actor; carries Neo's world position, yaw and death tilt. */
  carrier: Group;
  /** The current actor; replaced by `applyLoadedAsset`. */
  readonly actor: HumanoidActor;
  applyLoadedAsset(
    asset: LoadedCharacterAsset,
    envMap: Texture | null,
    envIntensity: number,
  ): void;
  /** Places the carrier, tilts it by `dying` (0..1) and updates the actor at the origin. */
  update(
    dt: number,
    pos: Vector3,
    dying: number,
    pose: Omit<HumanoidPoseInput, 'pos'>,
  ): void;
  reset(): void;
}

export function createNeoView(
  materials: HumanoidMaterialSet,
  envMap: Texture | null,
  envIntensity: number,
  appearance: {
    hasCoatTails: boolean;
    hasSunglasses: boolean;
    outfit?: 'standard' | 'courier';
    strikeTrail?: boolean;
  } = { hasCoatTails: true, hasSunglasses: true },
): NeoView {
  const options = { materials, ...appearance };
  const carrier = new Group();
  carrier.rotation.order = 'YXZ';

  function build(
    loadedAsset: LoadedCharacterAsset | undefined,
    env: Texture | null,
    intensity: number,
  ): HumanoidActor {
    const next = createHumanoidActor({
      ...options,
      loadedAsset,
      envMap: env,
      envIntensity: intensity,
    });
    next.root.traverse((node) => {
      if (node instanceof Mesh) node.layers.enable(CODE_VISION.neoLayer);
    });
    carrier.add(next.root);
    return next;
  }

  let actor = build(undefined, envMap, envIntensity);

  return {
    carrier,
    get actor() {
      return actor;
    },
    applyLoadedAsset(asset, env, intensity) {
      const renderMode = actor.renderMode;
      carrier.remove(actor.root);
      actor = build(asset, env, intensity);
      actor.setRenderMode(renderMode);
    },
    update(dt, pos, dying, pose) {
      carrier.position.copy(pos);
      carrier.rotation.y = pose.yaw;
      carrier.rotation.x = 0 - (Math.PI / 2) * dying;
      // Carrier owns world yaw; actor still receives yaw for coat velocity/yawRate.
      actor.update(dt, {
        ...pose,
        pos: ZERO,
        applyRootYaw: false,
        stunt: dying > 0 ? undefined : pose.stunt,
      });
    },
    reset() {
      actor.reset();
    },
  };
}
