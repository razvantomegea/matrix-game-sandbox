import {
  AnimationMixer,
  Euler,
  Group,
  type Material,
  MathUtils,
  type Object3D,
  Quaternion,
  type Texture,
  type Vector3,
} from 'three';
import type { NeoRenderMode } from '../camera';
import { type CombatState, strikeEnvelope } from '../combat';
import { CIVILIAN, COMBAT, FLIGHT, PLAYER } from '../config';
import type { Mode } from '../player';
import {
  cloneLoadedCharacter,
  type LoadedCharacterAsset,
  type MixamoBoneMap,
} from './asset-loader';
import {
  BASE_HEIGHT,
  buildProceduralHumanoidMesh,
  HIPS_HEIGHT_RATIO,
  type ProceduralHumanoidJoints,
} from './human-mesh';
import { type HumanoidMaterialSet, upgradeLoadedModelMaterials } from './materials';

export interface CoatPhysicsState {
  backPitch: number;
  backVel: number;
  sideSplay: number;
  sideVel: number;
  flutterPhase: number;
  panelPitch: [number, number, number];
}

export interface CoatStepInput {
  horizontalSpeed: number;
  verticalVel: number;
  angularImpulse: number;
  flying: boolean;
  kicking: boolean;
}

export interface HumanoidPoseInput {
  pos: Vector3;
  yaw: number;
  pitch: number;
  roll?: number;
  horizontalSpeed: number;
  verticalVel: number;
  forwardMove?: number;
  strafeMove?: number;
  mode: Mode;
  wallSide?: -1 | 0 | 1;
  combat?: CombatState;
  bulletTimeActive?: boolean;
  stoppingBullets?: boolean;
  lookUp?: boolean;
  panicking?: boolean;
  aiming?: boolean;
  staggered?: boolean;
}

export interface HumanoidActor {
  root: Group;
  coat: CoatPhysicsState;
  usingGlb: boolean;
  renderMode: NeoRenderMode;
  update(dt: number, input: HumanoidPoseInput): void;
  setRenderMode(mode: NeoRenderMode): void;
}

const PANEL_PITCH_MIN = 0.04;
const PANEL_PITCH_MAX = 1.38;
const SPLAY_MAX = 0.9;
const COAT_STIFFNESS = 70;
const COAT_DAMPING = 11;
const COAT_MAX_STEP = 0.05;
const PANEL_SCALE = [1, 0.85, 0.85] as const;
const SPLAY_SIGN = [0, -1, 1] as const;
const POSE_EASE = 16;
const STRIKE_EASE = 30;
const AIM_PITCH_LIMIT = 0.8;
const AIM_CHEST_TURN = 0.25;
const STAGGER_LEAN = 0.35;
const STAGGER_ARM_SPREAD = 0.6;

type Euler3 = [number, number, number];
type JointKey = Exclude<keyof ProceduralHumanoidJoints, 'root' | 'coatPanels'>;

const JOINT_KEYS: readonly JointKey[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'leftArm',
  'leftForeArm',
  'rightArm',
  'rightForeArm',
  'leftUpLeg',
  'leftLeg',
  'rightUpLeg',
  'rightLeg',
];
const BONE_KEYS = ['spine', 'chest', 'neck', 'head'] as const;

type Pose = Record<JointKey, Euler3> & { hipsY: number };

function createPose(): Pose {
  return {
    hipsY: 0,
    hips: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    leftArm: [0, 0, 0],
    leftForeArm: [0, 0, 0],
    rightArm: [0, 0, 0],
    rightForeArm: [0, 0, 0],
    leftUpLeg: [0, 0, 0],
    leftLeg: [0, 0, 0],
    rightUpLeg: [0, 0, 0],
    rightLeg: [0, 0, 0],
  };
}

function set(joint: Euler3, x: number, y = 0, z = 0): void {
  joint[0] = x;
  joint[1] = y;
  joint[2] = z;
}

function blendTo(joint: Euler3, x: number, y: number, z: number, w: number): void {
  joint[0] = MathUtils.lerp(joint[0], x, w);
  joint[1] = MathUtils.lerp(joint[1], y, w);
  joint[2] = MathUtils.lerp(joint[2], z, w);
}

function clampWithVelocity(
  value: number,
  vel: number,
  min: number,
  max: number,
): [number, number] {
  if (value < min) return [min, Math.max(0, vel)];
  if (value > max) return [max, Math.min(0, vel)];
  return [value, vel];
}

export function createCoatPhysicsState(): CoatPhysicsState {
  return {
    backPitch: 0.1,
    backVel: 0,
    sideSplay: 0.05,
    sideVel: 0,
    flutterPhase: 0,
    panelPitch: [0.1, 0.085, 0.085],
  };
}

export function stepCoatPhysics(
  coat: CoatPhysicsState,
  input: CoatStepInput,
  dt: number,
): void {
  const step = Math.min(dt, COAT_MAX_STEP);
  if (step <= 0) return;

  const speedLift = 1 - Math.exp(-input.horizontalSpeed / 12);
  const fall = MathUtils.clamp(-input.verticalVel / 30, 0, 1);
  const rise = MathUtils.clamp(input.verticalVel / 20, 0, 1);
  const flight = input.flying ? Math.min(1, input.horizontalSpeed / 60) : 0;
  const kick = input.kicking ? 1 : 0;

  const backTarget =
    0.1 +
    0.5 * speedLift +
    0.4 * flight +
    0.45 * fall -
    0.06 * rise +
    Math.min(0.4, Math.abs(input.angularImpulse) * 0.3) +
    0.25 * kick;
  const splayTarget = 0.05 + 0.3 * speedLift + 0.3 * kick + 0.15 * fall;

  coat.backVel +=
    (COAT_STIFFNESS * (backTarget - coat.backPitch) - COAT_DAMPING * coat.backVel) * step;
  coat.backPitch += coat.backVel * step;
  [coat.backPitch, coat.backVel] = clampWithVelocity(
    coat.backPitch,
    coat.backVel,
    PANEL_PITCH_MIN,
    PANEL_PITCH_MAX,
  );

  coat.sideVel +=
    (COAT_STIFFNESS * (splayTarget - coat.sideSplay) - COAT_DAMPING * coat.sideVel) *
    step;
  coat.sideSplay += coat.sideVel * step;
  [coat.sideSplay, coat.sideVel] = clampWithVelocity(
    coat.sideSplay,
    coat.sideVel,
    0,
    SPLAY_MAX,
  );

  const flutterAmp = Math.min(0.18, (input.horizontalSpeed / 220) * 0.18);
  coat.flutterPhase += step * (6 + Math.min(input.horizontalSpeed, 220) * 0.12);
  for (let i = 0; i < 3; i += 1) {
    coat.panelPitch[i] = MathUtils.clamp(
      coat.backPitch * (PANEL_SCALE[i] ?? 1) +
        flutterAmp * Math.sin(coat.flutterPhase + i * 2.1),
      PANEL_PITCH_MIN,
      PANEL_PITCH_MAX,
    );
  }
}

function solvePose(
  pose: Pose,
  input: HumanoidPoseInput,
  speed: number,
  clock: number,
  flyAmount: number,
): void {
  const { mode, combat } = input;
  const forwardMove = input.forwardMove ?? 0;
  const moving = mode === 'ground' || mode === 'wallrun';
  const amp = moving ? MathUtils.clamp(speed / PLAYER.sprintSpeed, 0, 1.1) : 0;
  const stride = Math.sin(clock);
  const breath = Math.sin(clock * 0.45);

  set(pose.chest, breath * 0.02);
  set(pose.leftArm, 0, 0, -0.08);
  set(pose.rightArm, 0, 0, 0.08);
  set(pose.leftForeArm, 0.25);
  set(pose.rightForeArm, 0.25);
  set(pose.head, MathUtils.clamp(input.pitch, -0.6, 0.6) * 0.5);

  if (amp > 0.02) {
    set(pose.leftUpLeg, stride * 0.8 * amp);
    set(pose.rightUpLeg, -stride * 0.8 * amp);
    set(pose.leftLeg, -Math.max(0, Math.cos(clock)) * amp);
    set(pose.rightLeg, -Math.max(0, -Math.cos(clock)) * amp);
    set(pose.leftArm, -stride * 0.7 * amp, 0, -0.08);
    set(pose.rightArm, stride * 0.7 * amp, 0, 0.08);
    set(pose.leftForeArm, 0.3 + 0.7 * amp);
    set(pose.rightForeArm, 0.3 + 0.7 * amp);
    set(pose.spine, -0.12 * amp, -stride * 0.18 * amp);
    set(pose.hips, 0, stride * 0.12 * amp);
    pose.hipsY = -Math.abs(Math.cos(clock)) * 0.04 * amp;
  }

  if (mode === 'air') {
    const fall = MathUtils.clamp(-input.verticalVel / 20, 0, 1);
    set(pose.leftUpLeg, 0.6);
    set(pose.rightUpLeg, 0.1);
    set(pose.leftLeg, -0.9);
    set(pose.rightLeg, -0.3);
    set(pose.leftArm, 0, 0, -(0.5 + 0.3 * fall));
    set(pose.rightArm, 0, 0, 0.5 + 0.3 * fall);
    set(pose.spine, -0.08);
  }

  if (mode === 'wallrun') {
    const side = input.wallSide ?? 0;
    const wallArm = side > 0 ? pose.rightArm : pose.leftArm;
    set(wallArm, 0, 0, side * 0.9);
  }

  if (input.lookUp) {
    set(pose.neck, 0.3);
    set(pose.head, 0.6);
    set(pose.chest, 0.12);
  }

  if (input.panicking) {
    const flail = Math.sin(clock * 1.3) * 0.6;
    set(pose.leftArm, 1.8 + flail, 0, -0.3);
    set(pose.rightArm, 1.8 - flail, 0, 0.3);
    set(pose.leftForeArm, 0.6);
    set(pose.rightForeArm, 0.6);
  }

  if (combat?.guarding) {
    set(pose.leftArm, 1.1, 0, -0.25);
    set(pose.leftForeArm, 1.5);
    set(pose.rightArm, 0.95, 0, 0.2);
    set(pose.rightForeArm, 1.7);
    set(pose.spine, -0.05, -0.2);
  }

  if (input.stoppingBullets) {
    set(pose.rightArm, 1.5, 0, 0.1);
    set(pose.rightForeArm, 0.15);
  }

  if (combat && combat.phase !== 'none') {
    const u = MathUtils.clamp((strikeEnvelope(combat) + 0.22) / 1.22, 0, 1);
    if (combat.action === 'punch') {
      const finisher = combat.comboStep >= COMBAT.comboSteps;
      const rightHand = combat.comboStep % 2 === 1;
      const striking = [rightHand ? pose.rightArm : pose.leftArm];
      const strikingFore = [rightHand ? pose.rightForeArm : pose.leftForeArm];
      if (finisher) {
        striking.push(rightHand ? pose.leftArm : pose.rightArm);
        strikingFore.push(rightHand ? pose.leftForeArm : pose.rightForeArm);
      } else {
        const off = rightHand ? 'left' : 'right';
        const sign = rightHand ? -1 : 1;
        set(pose[`${off}Arm`], 1, 0, sign * 0.2);
        set(pose[`${off}ForeArm`], 1.6);
        set(pose.spine, -0.05, (rightHand ? 1 : -1) * 0.4 * u);
        set(pose.hips, 0, (rightHand ? 1 : -1) * 0.2 * u);
      }
      for (const arm of striking) set(arm, 0.8 + 0.75 * u);
      for (const fore of strikingFore) set(fore, 1.9 - 1.8 * u);
    } else if (combat.action === 'kick') {
      set(pose.rightUpLeg, 0.3 + 1.4 * u);
      set(pose.rightLeg, -1.4 + 1.3 * u);
      set(pose.leftUpLeg, -0.1);
      set(pose.leftLeg, -0.15);
      set(pose.spine, 0.38 * u);
      set(pose.leftArm, 0.3, 0, -0.7 * u);
      set(pose.rightArm, 0.3, 0, 0.7 * u);
    }
  }

  if (input.aiming) {
    const aimPitch = MathUtils.clamp(input.pitch, -AIM_PITCH_LIMIT, AIM_PITCH_LIMIT);
    set(pose.rightArm, Math.PI / 2 + aimPitch, 0, 0.08);
    set(pose.rightForeArm, 0);
    pose.chest[1] = AIM_CHEST_TURN;
  }

  if (input.staggered) {
    pose.spine[0] = STAGGER_LEAN;
    pose.chest[0] = STAGGER_LEAN;
    set(pose.leftArm, 0, 0, -STAGGER_ARM_SPREAD);
    set(pose.rightArm, 0, 0, STAGGER_ARM_SPREAD);
  }

  if (input.bulletTimeActive) {
    pose.spine[0] += 0.12 + 0.3 * MathUtils.clamp(-forwardMove, 0, 1);
  }

  if (flyAmount > 0) {
    const superT = MathUtils.clamp(
      (speed - FLIGHT.speed) / (FLIGHT.superSpeed - FLIGHT.speed),
      0,
      1,
    );
    blendTo(pose.rightArm, 2.9, 0, 0, flyAmount);
    blendTo(pose.leftArm, MathUtils.lerp(0.3, 2.9, superT), 0, 0, flyAmount);
    blendTo(pose.rightForeArm, 0, 0, 0, flyAmount);
    blendTo(pose.leftForeArm, 0, 0, 0, flyAmount);
    blendTo(pose.leftUpLeg, -0.1, 0, 0, flyAmount);
    blendTo(pose.rightUpLeg, -0.1, 0, 0, flyAmount);
    blendTo(pose.leftLeg, -0.15, 0, 0, flyAmount);
    blendTo(pose.rightLeg, -0.15, 0, 0, flyAmount);
    blendTo(pose.spine, 0.1, 0, 0, flyAmount);
    blendTo(pose.neck, 0.35, 0, 0, flyAmount);
    blendTo(pose.head, 0.7, 0, 0, flyAmount);
  }
}

function updateHumanoidActor(
  rig: {
    pose: Pose;
    clock: number;
    flyAmount: number;
    prevYaw: number;
    hipsHeight: number;
  },
  actor: HumanoidActor,
  body: Group,
  dt: number,
  input: HumanoidPoseInput,
): void {
  const hs = input.panicking
    ? Math.max(input.horizontalSpeed, CIVILIAN.fleeSpeed)
    : input.horizontalSpeed;
  const speed = Math.hypot(hs, input.verticalVel);
  rig.clock += dt * (2.2 + hs * 0.9);

  const flyTarget =
    input.mode === 'flying'
      ? MathUtils.clamp((speed - FLIGHT.landSpeed) / (FLIGHT.speed * 0.5), 0, 1)
      : 0;
  rig.flyAmount = MathUtils.damp(rig.flyAmount, flyTarget, 6, dt);

  for (const key of JOINT_KEYS) rig.pose[key].fill(0);
  rig.pose.hipsY = 0;
  solvePose(rig.pose, input, speed, rig.clock, rig.flyAmount);

  const yawDelta = Number.isNaN(rig.prevYaw)
    ? 0
    : Math.atan2(Math.sin(input.yaw - rig.prevYaw), Math.cos(input.yaw - rig.prevYaw));
  rig.prevYaw = input.yaw;
  const combat = input.combat;
  stepCoatPhysics(
    actor.coat,
    {
      horizontalSpeed: input.horizontalSpeed,
      verticalVel: input.verticalVel,
      angularImpulse: dt > 0 ? yawDelta / dt : 0,
      flying: input.mode === 'flying',
      kicking: combat?.action === 'kick' && combat.phase !== 'none',
    },
    dt,
  );

  actor.root.position.copy(input.pos);
  actor.root.rotation.y = input.yaw;

  const pitch = (input.pitch - Math.PI / 2) * rig.flyAmount;
  const lean =
    (input.mode === 'wallrun' ? (input.wallSide ?? 0) * 0.25 : 0) +
    (input.bulletTimeActive ? -(input.strafeMove ?? 0) * 0.35 : 0);
  body.rotation.x = pitch;
  body.rotation.y = -(input.roll ?? 0) * rig.flyAmount;
  body.rotation.z = lean * (1 - rig.flyAmount);
  body.position.set(
    0,
    rig.hipsHeight * (1 - Math.cos(pitch)),
    -rig.hipsHeight * Math.sin(pitch),
  );
}

export function createHumanoidActor(options: {
  materials: HumanoidMaterialSet;
  height?: number;
  hasCoatTails?: boolean;
  hasSunglasses?: boolean;
  loadedAsset?: LoadedCharacterAsset;
  envMap?: Texture | null;
  envIntensity?: number;
  attachments?: { head?: Object3D[]; rightHand?: Object3D[] };
}): HumanoidActor {
  const height = options.height ?? BASE_HEIGHT;
  const root = new Group();
  const body = new Group();
  root.add(body);

  let joints: ProceduralHumanoidJoints | null = null;
  let bones: MixamoBoneMap = {};
  let mixer: AnimationMixer | null = null;
  let dedicated: Material[] = options.materials.all;

  if (options.loadedAsset) {
    const cloned = cloneLoadedCharacter(options.loadedAsset);
    cloned.root.rotation.y = Math.PI;
    body.add(cloned.root);
    bones = cloned.bones;
    dedicated = upgradeLoadedModelMaterials(
      cloned.root,
      options.envMap ?? null,
      options.envIntensity ?? 1,
    );
    const clip = cloned.animations[0];
    if (clip) {
      mixer = new AnimationMixer(cloned.root);
      mixer.clipAction(clip).play();
    }
  } else {
    joints = buildProceduralHumanoidMesh({
      materials: options.materials,
      height,
      hasCoatTails: options.hasCoatTails ?? false,
      hasSunglasses: options.hasSunglasses ?? false,
    });
    body.add(joints.root);
  }

  const attachmentHosts = {
    head: joints?.head ?? bones.head,
    rightHand: joints?.rightForeArm ?? bones.rightForeArm,
  };
  for (const slot of ['head', 'rightHand'] as const) {
    const host = attachmentHosts[slot];
    const items = options.attachments?.[slot] ?? [];
    // `Object3D.add()` with no arguments logs a console error.
    if (host && items.length > 0) host.add(...items);
  }

  const restQuats = new Map<string, Quaternion>();
  for (const key of BONE_KEYS) {
    const bone = bones[key];
    if (bone) restQuats.set(key, bone.quaternion.clone());
  }
  const delta = new Quaternion();
  const euler = new Euler();

  const hipsBaseY = joints?.hips.position.y ?? 0;
  const rig = {
    pose: createPose(),
    clock: 0,
    flyAmount: 0,
    prevYaw: Number.NaN,
    hipsHeight: height * HIPS_HEIGHT_RATIO,
  };

  const actor: HumanoidActor = {
    root,
    coat: createCoatPhysicsState(),
    usingGlb: options.loadedAsset !== undefined,
    renderMode: 'visible',
    update(dt, input) {
      const safeDt = Math.max(0, dt);
      updateHumanoidActor(rig, actor, body, safeDt, input);
      const lambda =
        input.combat && input.combat.phase !== 'none' ? STRIKE_EASE : POSE_EASE;

      if (joints) {
        for (const key of JOINT_KEYS) {
          const target = rig.pose[key];
          const rot = joints[key].rotation;
          rot.x = MathUtils.damp(rot.x, target[0], lambda, safeDt);
          rot.y = MathUtils.damp(rot.y, target[1], lambda, safeDt);
          rot.z = MathUtils.damp(rot.z, target[2], lambda, safeDt);
        }
        joints.hips.position.y = MathUtils.damp(
          joints.hips.position.y,
          hipsBaseY + rig.pose.hipsY,
          lambda,
          safeDt,
        );
        const panels = joints.coatPanels;
        if (panels) {
          panels.forEach((panel, i) => {
            panel.rotation.x = -(actor.coat.panelPitch[i] ?? PANEL_PITCH_MIN);
            panel.rotation.z = (SPLAY_SIGN[i] ?? 0) * actor.coat.sideSplay;
          });
        }
      }

      if (mixer) {
        mixer.update(safeDt);
      } else {
        for (const key of BONE_KEYS) {
          const bone = bones[key];
          const rest = restQuats.get(key);
          if (!bone || !rest) continue;
          const target = rig.pose[key];
          euler.set(-target[0], target[1], -target[2]);
          delta.setFromEuler(euler).multiply(rest);
          bone.quaternion.slerp(delta, 1 - Math.exp(-lambda * safeDt));
        }
      }
    },
    setRenderMode(mode) {
      actor.renderMode = mode;
      const visible = mode === 'visible';
      for (const material of dedicated) {
        material.colorWrite = visible;
        material.depthWrite = visible;
      }
    },
  };
  return actor;
}
