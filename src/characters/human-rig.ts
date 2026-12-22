import {
  AnimationMixer,
  Box3,
  Euler,
  Group,
  type Material,
  MathUtils,
  type Object3D,
  Quaternion,
  type Texture,
  Vector3,
} from 'three';
import type { NeoRenderMode } from '../camera';
import type { CombatState } from '../combat';
import { CIVILIAN, COMBAT, FLIGHT, PLAYER, STUNT } from '../config';
import { type StrikeKinematics, strikeKinematics } from '../strike-motion';
import { isGroundStunt, type StuntKind, stuntProgress } from '../stunts';
import {
  cloneLoadedCharacter,
  type LoadedCharacterAsset,
  type MixamoBoneMap,
} from './asset-loader';
import {
  type CoatCloth,
  createCoatCloth,
  createLegCapsules,
  fillCoatPins,
  resetCoatCloth,
  restPins,
  stepActorCoat,
} from './coat-cloth';
import {
  BASE_HEIGHT,
  buildProceduralHumanoidMesh,
  HIPS_HEIGHT_RATIO,
  type ProceduralHumanoidJoints,
  SHIN_FOOT_LEN,
} from './human-mesh';
import { advanceStride, type StrideState } from './locomotion';
import { type HumanoidMaterialSet, upgradeLoadedModelMaterials } from './materials';
import { createNeoClipPlayer, type NeoClipPlayer, selectNeoClip } from './neo-animation';
import {
  blendTo,
  createPose,
  type Euler3,
  type HumanoidPoseInput,
  JOINT_KEYS,
  set,
} from './pose';
import { poseLambda, solvePose, writeProceduralJoints } from './solve-pose';
import { createStrikeTrail, type StrikeTrail, stepStrikeTrail } from './strike-trail';
import {
  createStuntPose,
  type StuntPose,
  sampleStuntPose,
  stuntWeight,
} from './stunt-poses';

export type { Capsule, CoatCloth } from './coat-cloth';
export type { HumanoidPoseInput } from './pose';

export interface HumanoidActor {
  root: Group;
  coat: CoatCloth | null;
  usingGlb: boolean;
  renderMode: NeoRenderMode;
  update(dt: number, input: HumanoidPoseInput): void;
  setRenderMode(mode: NeoRenderMode): void;
  reset(): void;
}

const BONE_KEYS = ['spine', 'chest', 'neck', 'head'] as const;
const FOOT_LOCAL_Y = -SHIN_FOOT_LEN;
const _pins = restPins();
const _capsules = createLegCapsules();
const NO_STRIKE: StrikeKinematics = { stage: 'none', stageT: 0, progress: 0 };
const _box = new Box3();
const _turn = new Quaternion();
const _turnEuler = new Euler();
const _pivot = new Vector3();
const _rootPos = new Vector3();
const AXES = [0, 1, 2] as const;
const STUNT_POSE_EASE = 30;

function wrapPi(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function shortestDelta(from: number, to: number): number {
  return wrapPi(to - from);
}

interface StuntRig {
  stuntPose: StuntPose;
  stuntFade: number;
  flip: Euler3;
  groundWeight: number;
  prevKind: StuntKind | null;
  prevTime: number;
  carryPose: StuntPose;
  carryWeight: number;
  flipCarry: Euler3;
}

function createStuntRig(): StuntRig {
  return {
    stuntPose: createStuntPose(),
    stuntFade: 0,
    flip: [0, 0, 0],
    groundWeight: 0,
    prevKind: null,
    prevTime: 0,
    carryPose: createStuntPose(),
    carryWeight: 0,
    flipCarry: [0, 0, 0],
  };
}

function easeToUpright(angles: Euler3, dt: number): void {
  for (const axis of AXES) {
    const eased = MathUtils.damp(wrapPi(angles[axis]), 0, STUNT.poseCarryEase, dt);
    angles[axis] = Math.abs(eased) < 1e-3 ? 0 : eased;
  }
}

/** Advances the stunt pose and returns its blend weight over the normal pose. */
function stepStuntRig(
  r: StuntRig,
  stunt: HumanoidPoseInput['stunt'],
  dt: number,
): number {
  const fade = dt / STUNT.poseFadeSec;
  if (!stunt || stunt.kind === null) {
    r.prevKind = null;
    r.stuntFade = Math.max(0, r.stuntFade - fade);
    r.groundWeight = Math.max(0, r.groundWeight - fade);
    easeToUpright(r.flip, dt);
    return r.stuntFade;
  }

  if (stunt.kind !== r.prevKind || stunt.time < r.prevTime) {
    for (const key of JOINT_KEYS)
      set(r.carryPose.joints[key], ...r.stuntPose.joints[key]);
    r.carryWeight = r.stuntFade;
    for (const axis of AXES) r.flipCarry[axis] = wrapPi(r.flip[axis]);
  }
  r.carryWeight = Math.max(0, r.carryWeight - fade);
  easeToUpright(r.flipCarry, dt);

  const p = stuntProgress(stunt);
  sampleStuntPose(r.stuntPose, stunt.kind, p, stunt.side);
  for (const key of JOINT_KEYS) {
    blendTo(r.stuntPose.joints[key], ...r.carryPose.joints[key], r.carryWeight);
  }
  for (const axis of AXES) r.flip[axis] = r.stuntPose.flip[axis] + r.flipCarry[axis];

  const weight = Math.max(stuntWeight(p), r.carryWeight);
  r.stuntFade = weight;
  r.groundWeight = isGroundStunt(stunt.kind)
    ? weight
    : Math.max(0, r.groundWeight - fade);
  r.prevKind = stunt.kind;
  r.prevTime = stunt.time;
  return weight;
}

export function createHumanoidActor(options: {
  materials: HumanoidMaterialSet;
  height?: number;
  hasCoatTails?: boolean;
  hasSunglasses?: boolean;
  strikeTrail?: boolean;
  outfit?: 'standard' | 'courier';
  loadedAsset?: LoadedCharacterAsset;
  envMap?: Texture | null;
  envIntensity?: number;
  attachments?: { head?: Object3D[]; rightHand?: Object3D[] };
}): HumanoidActor {
  const height = options.height ?? BASE_HEIGHT;
  const hasCoatTails = options.hasCoatTails ?? false;
  const root = new Group();
  const body = new Group();
  root.add(body);

  let joints: ProceduralHumanoidJoints | null = null;
  let bones: MixamoBoneMap = {};
  let mixer: AnimationMixer | null = null;
  let clipPlayer: NeoClipPlayer | null = null;
  let dedicated: Material[] = options.materials.all;
  let coat: CoatCloth | null = null;
  let trail: StrikeTrail | null = null;
  let loadedRoot: Object3D | null = null;

  if (options.loadedAsset) {
    const cloned = cloneLoadedCharacter(options.loadedAsset);
    cloned.root.rotation.y = Math.PI;
    body.add(cloned.root);
    loadedRoot = cloned.root;
    bones = cloned.bones;
    dedicated = upgradeLoadedModelMaterials(
      cloned.root,
      options.envMap ?? null,
      options.envIntensity ?? 1,
    );
    const clips = options.loadedAsset.clips;
    const clip = cloned.animations[0];
    if (clips) {
      clipPlayer = createNeoClipPlayer(cloned.root, clips);
    } else if (clip) {
      mixer = new AnimationMixer(cloned.root);
      mixer.clipAction(clip).play();
    }
  } else {
    joints = buildProceduralHumanoidMesh({
      materials: options.materials,
      height,
      hasCoatTails,
      hasSunglasses: options.hasSunglasses ?? false,
      outfit: options.outfit,
    });
    body.add(joints.root);
    if (hasCoatTails) {
      coat = createCoatCloth(options.materials.coat);
      root.add(coat.mesh);
      dedicated = [...dedicated, coat.mesh.material as Material];
    }
    if (options.strikeTrail ?? hasCoatTails) {
      trail = createStrikeTrail();
      root.add(trail.mesh);
    }
  }

  const model = joints?.root ?? loadedRoot;
  const modelBase = model?.quaternion.clone() ?? new Quaternion();
  let modelTurned = false;
  let stuntRig = createStuntRig();

  function restoreModel(): void {
    if (!model || !modelTurned) return;
    model.quaternion.copy(modelBase);
    model.position.set(0, 0, 0);
    modelTurned = false;
  }

  function placeModel(weight: number, stunt: HumanoidPoseInput['stunt']): void {
    const { flip, groundWeight } = stuntRig;
    if (!model) return;
    if (weight <= 0 && groundWeight <= 0 && flip.every((angle) => angle === 0)) {
      restoreModel();
      return;
    }
    modelTurned = true;
    _turn.setFromEuler(_turnEuler.set(flip[0], flip[1], flip[2], 'YXZ'));
    _pivot.set(0, rig.hipsHeight, 0);
    model.quaternion.copy(_turn).multiply(modelBase);
    model.position.copy(_pivot).sub(_pivot.applyQuaternion(_turn));
    if (groundWeight <= 0) return;
    if (joints) {
      root.updateWorldMatrix(true, true);
      const lowest =
        _box.setFromObject(model, true).min.y - root.getWorldPosition(_rootPos).y;
      model.position.y -= lowest * groundWeight;
    } else if (stunt && isGroundStunt(stunt.kind)) {
      model.position.y -= 0.5 * Math.sin(Math.PI * stuntProgress(stunt)) * groundWeight;
    }
  }

  const attachmentHosts = {
    head: joints?.head ?? bones.head,
    rightHand: joints?.rightForeArm ?? bones.rightForeArm,
  };
  for (const slot of ['head', 'rightHand'] as const) {
    const host = attachmentHosts[slot];
    const items = options.attachments?.[slot] ?? [];
    if (host && items.length > 0) host.add(...items);
  }

  const restQuats = new Map<string, Quaternion>();
  for (const key of BONE_KEYS) {
    const bone = bones[key];
    if (bone) restQuats.set(key, bone.quaternion.clone());
  }
  const delta = new Quaternion();
  const euler = new Euler();
  const hipsBaseX = joints?.hips.position.x ?? 0;
  const hipsBaseY = joints?.hips.position.y ?? 0;
  const hipsBaseZ = joints?.hips.position.z ?? 0;

  const rig = {
    pose: createPose(),
    clock: 0,
    flyAmount: 0,
    prevYaw: Number.NaN,
    hipsHeight: height * HIPS_HEIGHT_RATIO,
    stride: { phase: 0 } satisfies StrideState,
    stanceTimer: 0,
    bodyYaw: 0,
    prevPhase: 'none' as CombatState['phase'],
    hitStopVibe: 0,
    hasPrevVel: false,
    prevVelLocal: new Vector3(),
  };

  const actor: HumanoidActor = {
    root,
    coat,
    usingGlb: options.loadedAsset !== undefined,
    renderMode: 'visible',
    update(dt, input) {
      const safeDt = Math.max(0, dt);
      const combat = input.combat;
      const hs = input.panicking
        ? Math.max(input.horizontalSpeed, CIVILIAN.fleeSpeed)
        : input.horizontalSpeed;
      const speed = Math.hypot(hs, input.verticalVel);
      rig.clock += safeDt * (2.2 + hs * 0.9);
      if (input.mode === 'ground' || input.mode === 'wallrun') {
        advanceStride(rig.stride, hs, safeDt);
      }

      if (
        combat &&
        (combat.phase !== 'none' || combat.guarding || combat.parryFlashTimer > 0)
      ) {
        rig.stanceTimer = COMBAT.stanceHoldSec;
      } else {
        rig.stanceTimer = Math.max(0, rig.stanceTimer - safeDt);
      }
      const stanceActive =
        input.mode === 'ground' && hs < PLAYER.walkSpeed * 0.6 && rig.stanceTimer > 0;

      const flyTarget =
        input.mode === 'flying'
          ? MathUtils.clamp((speed - FLIGHT.landSpeed) / (FLIGHT.speed * 0.5), 0, 1)
          : 0;
      rig.flyAmount = MathUtils.damp(rig.flyAmount, flyTarget, 6, safeDt);

      for (const key of JOINT_KEYS) rig.pose[key].fill(0);
      set(rig.pose.hipsOffset, 0, 0, 0);
      rig.pose.bodyYaw = 0;
      rig.pose.grip[0] = 0;
      rig.pose.grip[1] = 0;
      solvePose(
        rig.pose,
        input,
        speed,
        rig.clock,
        rig.flyAmount,
        rig.stride,
        stanceActive,
      );

      const stuntBlend = stepStuntRig(stuntRig, input.stunt, safeDt);
      if (stuntBlend > 0) {
        for (const key of JOINT_KEYS) {
          blendTo(rig.pose[key], ...stuntRig.stuntPose.joints[key], stuntBlend);
        }
        for (const axis of AXES) rig.pose.hipsOffset[axis] *= 1 - stuntBlend;
        rig.pose.bodyYaw *= 1 - stuntBlend;
      }

      if (combat && rig.prevPhase !== 'recovery' && combat.phase === 'recovery') {
        rig.bodyYaw = wrapPi(rig.bodyYaw);
      }
      rig.prevPhase = combat?.phase ?? 'none';

      const yawDelta = Number.isNaN(rig.prevYaw)
        ? 0
        : Math.atan2(
            Math.sin(input.yaw - rig.prevYaw),
            Math.cos(input.yaw - rig.prevYaw),
          );
      rig.prevYaw = input.yaw;

      actor.root.position.copy(input.pos);
      if (input.applyRootYaw !== false) {
        actor.root.rotation.y = input.yaw;
      }

      const lambda = input.stunt?.kind
        ? STUNT_POSE_EASE
        : poseLambda(combat, !!input.bulletTimeActive);
      const direct = !Number.isFinite(lambda);
      if (direct) rig.bodyYaw = rig.pose.bodyYaw;
      else {
        rig.bodyYaw +=
          shortestDelta(rig.bodyYaw, rig.pose.bodyYaw) * (1 - Math.exp(-lambda * safeDt));
      }

      const kin = combat && strikeKinematics(combat);
      const clipDriven =
        clipPlayer?.update(
          selectNeoClip(input, combat, kin ?? NO_STRIKE, stanceActive),
          kin ?? NO_STRIKE,
          hs,
          safeDt,
        ) ?? false;

      const pitch = (input.pitch - Math.PI / 2) * rig.flyAmount;
      const lean =
        (input.mode === 'wallrun' ? (input.wallSide ?? 0) * 0.25 : 0) +
        (input.bulletTimeActive ? -(input.strafeMove ?? 0) * 0.35 : 0);
      body.rotation.x = pitch;
      body.rotation.y =
        -(input.roll ?? 0) * rig.flyAmount + (clipDriven ? 0 : rig.bodyYaw);
      body.rotation.z = lean * (1 - rig.flyAmount);
      body.position.set(
        0,
        rig.hipsHeight * (1 - Math.cos(pitch)),
        -rig.hipsHeight * Math.sin(pitch),
      );

      if (joints) {
        rig.hitStopVibe = writeProceduralJoints(
          joints,
          rig.pose,
          combat,
          lambda,
          direct,
          safeDt,
          { x: hipsBaseX, y: hipsBaseY, z: hipsBaseZ },
          rig.hitStopVibe,
        );
      }

      placeModel(stuntBlend, input.stunt);

      if (mixer) mixer.update(safeDt);
      else if (!clipDriven) {
        for (const key of BONE_KEYS) {
          const bone = bones[key];
          const rest = restQuats.get(key);
          if (!bone || !rest) continue;
          const target = rig.pose[key];
          euler.set(-target[0], target[1], -target[2]);
          delta.setFromEuler(euler).multiply(rest);
          bone.quaternion.slerp(delta, direct ? 1 : 1 - Math.exp(-lambda * safeDt));
        }
      }

      if (coat && joints) {
        rig.hasPrevVel = stepActorCoat({
          coat,
          joints,
          root,
          capsules: _capsules,
          pins: _pins,
          vel: input.vel,
          yaw: input.yaw,
          verticalVel: input.verticalVel,
          horizontalSpeed: input.horizontalSpeed,
          yawDelta,
          flight: input.mode === 'flying' ? Math.min(1, input.horizontalSpeed / 60) : 0,
          dt: safeDt,
          prevVelLocal: rig.prevVelLocal,
          hasPrevVel: rig.hasPrevVel,
        });
      }

      if (trail && joints) {
        const kick = combat?.action === 'kick';
        stepStrikeTrail(trail, {
          combat,
          renderMode: actor.renderMode,
          root,
          proximal: kick ? joints.rightLeg : joints.rightForeArm,
          distal: kick ? joints.rightLeg : joints.rightHand.fist,
          distalLocalY: kick ? FOOT_LOCAL_Y : 0,
          dt: safeDt,
          realDt: input.realDt ?? safeDt,
        });
      }
    },
    setRenderMode(mode) {
      actor.renderMode = mode;
      const visible = mode === 'visible';
      for (const material of dedicated) {
        material.colorWrite = visible;
        material.depthWrite = visible;
      }
      if (trail) trail.mesh.visible = visible;
    },
    reset() {
      stuntRig = createStuntRig();
      restoreModel();
      rig.stanceTimer = 0;
      rig.bodyYaw = 0;
      rig.flyAmount = 0;
      rig.prevYaw = Number.NaN;
      rig.hasPrevVel = false;
      rig.prevVelLocal.set(0, 0, 0);
      if (coat && joints) {
        root.updateWorldMatrix(true, true);
        fillCoatPins(joints.hips, root, _pins);
        resetCoatCloth(coat, _pins);
      }
      if (trail) trail.clear();
      clipPlayer?.reset();
    },
  };
  return actor;
}
