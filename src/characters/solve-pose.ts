import { MathUtils } from 'three';
import type { CombatState } from '../combat';
import { CIVILIAN, COMBAT, FLIGHT, PLAYER } from '../config';
import { strikeKinematics } from '../strike-motion';
import { MESH_LEG_LEN, type ProceduralHumanoidJoints } from './human-mesh';
import { legAngles, type StrideState } from './locomotion';
import { applyMartialArtsPose } from './martial-arts';
import { blendTo, type HumanoidPoseInput, JOINT_KEYS, type Pose, set } from './pose';

const AIM_PITCH_LIMIT = 0.8;
const AIM_CHEST_TURN = 0.25;
const STAGGER_LEAN = 0.35;
const STAGGER_ARM_SPREAD = 0.6;
export const POSE_EASE = 16;
const LEG_JOINTS: ReadonlySet<string> = new Set([
  'leftUpLeg',
  'rightUpLeg',
  'leftLeg',
  'rightLeg',
]);

export function solvePose(
  pose: Pose,
  input: HumanoidPoseInput,
  speed: number,
  clock: number,
  flyAmount: number,
  stride: StrideState,
  stanceActive: boolean,
): void {
  const { mode, combat } = input;
  const forwardMove = input.forwardMove ?? 0;
  const moving = mode === 'ground' || mode === 'wallrun';
  const hs = input.panicking
    ? Math.max(input.horizontalSpeed, CIVILIAN.fleeSpeed)
    : input.horizontalSpeed;
  const amp = moving ? MathUtils.clamp(hs / PLAYER.sprintSpeed, 0, 1.1) : 0;
  const breath = Math.sin(clock * 0.45);

  set(pose.chest, breath * 0.02);
  set(pose.leftArm, 0, 0, -0.08);
  set(pose.rightArm, 0, 0, 0.08);
  set(pose.leftForeArm, 0.25);
  set(pose.rightForeArm, 0.25);
  set(pose.head, MathUtils.clamp(input.pitch, -0.6, 0.6) * 0.5);

  if (amp > 0.02) {
    // Mesh bone length (not HIPS_HEIGHT) so rendered feet match the no-slip offset.
    const left = legAngles(stride.phase, hs, MESH_LEG_LEN);
    const right = legAngles(stride.phase + Math.PI, hs, MESH_LEG_LEN);
    set(pose.leftUpLeg, left.thigh);
    set(pose.rightUpLeg, right.thigh);
    set(pose.leftLeg, left.knee);
    set(pose.rightLeg, right.knee);
    set(pose.leftArm, -0.9 * left.thigh, 0, -0.08);
    set(pose.rightArm, -0.9 * right.thigh, 0, 0.08);
    set(pose.leftForeArm, 0.3 + 0.7 * amp);
    set(pose.rightForeArm, 0.3 + 0.7 * amp);
    set(pose.spine, -0.12 * amp, -left.thigh * 0.18 * amp);
    set(pose.hips, 0, left.thigh * 0.12 * amp, 0.06 * amp * Math.sin(stride.phase));
    pose.hipsOffset[1] = -Math.abs(Math.cos(stride.phase)) * 0.04 * amp;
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

  if (mode === 'flying' && flyAmount < 0.5 && input.verticalVel > 3) {
    set(pose.leftUpLeg, 1.1);
    set(pose.rightUpLeg, 1.0);
    set(pose.leftLeg, -2.0);
    set(pose.rightLeg, -1.9);
    set(pose.leftArm, 0.4, 0, -0.35);
    set(pose.rightArm, 0.4, 0, 0.35);
    set(pose.spine, 0.45);
  }

  if (mode === 'wallrun') {
    const side = input.wallSide ?? 0;
    set(side > 0 ? pose.rightArm : pose.leftArm, 0, 0, side * 0.9);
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

  if (input.stoppingBullets) {
    set(pose.rightArm, 1.5, 0, 0.1);
    set(pose.rightForeArm, 0.15);
  }

  if (combat) {
    applyMartialArtsPose(pose, {
      combat,
      kin: strikeKinematics(combat),
      stanceActive,
      bulletTime: !!input.bulletTimeActive,
      forwardMove,
      strafeMove: input.strafeMove ?? 0,
      clock,
    });
  } else if (input.bulletTimeActive) {
    pose.spine[0] += 0.12 + 0.3 * MathUtils.clamp(-forwardMove, 0, 1);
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

export function poseLambda(combat: CombatState | undefined, bulletTime: boolean): number {
  if (combat && combat.phase !== 'none') {
    const kin = strikeKinematics(combat);
    if (kin.stage === 'anticipation') return 40;
    if (kin.stage === 'snap' || kin.stage === 'hold') return Number.POSITIVE_INFINITY;
    if (kin.stage === 'recovery') return 3 / COMBAT.recoverySettleSec;
  }
  if (bulletTime) return 7;
  return POSE_EASE;
}

/** Write pose onto procedural joints; legs/hips are direct for R-06 no-slip. */
export function writeProceduralJoints(
  joints: ProceduralHumanoidJoints,
  pose: Pose,
  combat: CombatState | undefined,
  lambda: number,
  direct: boolean,
  safeDt: number,
  hipsBase: { x: number; y: number; z: number },
  hitStopVibe: number,
): number {
  const rightHand =
    combat?.action === 'punch' &&
    (combat.comboStep === 2 || combat.comboStep >= COMBAT.comboSteps);
  const distal =
    combat?.action === 'kick'
      ? joints.rightLeg
      : rightHand
        ? joints.rightForeArm
        : joints.leftForeArm;
  distal.rotation.x -= hitStopVibe;

  for (const key of JOINT_KEYS) {
    const target = pose[key];
    const rot = joints[key].rotation;
    if (direct || LEG_JOINTS.has(key)) rot.set(target[0], target[1], target[2]);
    else {
      rot.x = MathUtils.damp(rot.x, target[0], lambda, safeDt);
      rot.y = MathUtils.damp(rot.y, target[1], lambda, safeDt);
      rot.z = MathUtils.damp(rot.z, target[2], lambda, safeDt);
    }
  }
  joints.hips.position.set(
    hipsBase.x + pose.hipsOffset[0],
    hipsBase.y + pose.hipsOffset[1],
    hipsBase.z + pose.hipsOffset[2],
  );

  const h = combat?.hitStopTimer ?? 0;
  const vibe =
    h > 0 ? 0.03 * (h / COMBAT.hitStopSec) * Math.sin(h * Math.PI * 2 * 45) : 0;
  distal.rotation.x += vibe;

  const leftFist = pose.grip[0] >= 0.5;
  joints.leftHand.open.visible = !leftFist;
  joints.leftHand.fist.visible = leftFist;
  const rightFist = pose.grip[1] >= 0.5;
  joints.rightHand.open.visible = !rightFist;
  joints.rightHand.fist.visible = rightFist;
  return vibe;
}
