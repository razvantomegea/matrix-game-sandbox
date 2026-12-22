import {
  BoxGeometry,
  type BufferGeometry,
  type Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CombatState } from './combat';
import { COMBAT, PLAYER } from './config';
import type { Mode } from './player';
import { CHAIN_DELAY, chainExtension, strikeKinematics } from './strike-motion';

function strikeReach(combat: CombatState): number {
  const kin = strikeKinematics(combat);
  if (kin.stage === 'snap') return chainExtension(kin.stageT, CHAIN_DELAY.distal);
  if (kin.stage === 'hold') return 1;
  if (kin.stage === 'recovery') {
    const lambda = 3 / COMBAT.recoverySettleSec;
    return Math.exp(-lambda * kin.stageT * combat.phaseDuration);
  }
  return 0;
}

export interface RigUpdateInput {
  combat: CombatState;
  mode: Mode;
  speed: number;
  wallSide: -1 | 0 | 1;
  stoppingBullets: boolean;
}

export interface FirstPersonRig {
  update(dt: number, input: RigUpdateInput): void;
  setOutfitColors(sleeve: Color, trouser: Color): void;
  resize(aspect: number): void;
  render(renderer: WebGLRenderer): void;
  renderScene(renderer: WebGLRenderer): void;
}

interface LimbTarget {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
}

function buildSleeveGeometry(): BufferGeometry {
  const forearm = new CylinderGeometry(0.056, 0.068, 0.42, 12);
  forearm.rotateX(Math.PI / 2);
  forearm.translate(0, 0, 0.22);

  const cuff = new CylinderGeometry(0.064, 0.059, 0.07, 12);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, 0, 0.03);

  const strap = new BoxGeometry(0.132, 0.028, 0.03);
  strap.translate(0, 0.038, 0.05);

  return mergeGeometries([forearm, cuff, strap]);
}

function buildGloveGeometry(side: -1 | 1): BufferGeometry {
  const parts: BufferGeometry[] = [];

  const palm = new BoxGeometry(0.088, 0.034, 0.1);
  palm.translate(0, 0, -0.05);
  parts.push(palm);

  const wristCollar = new CylinderGeometry(0.044, 0.048, 0.035, 10);
  wristCollar.rotateX(Math.PI / 2);
  wristCollar.translate(0, 0, 0.005);
  parts.push(wristCollar);

  const fingerLengths = [0.074, 0.082, 0.077, 0.064];
  for (let i = 0; i < 4; i += 1) {
    const len = fingerLengths[i] ?? 0.072;
    const offsetX = (i - 1.5) * 0.021 * side;
    const finger = new BoxGeometry(0.018, 0.02, len);
    finger.translate(offsetX, 0.002, -0.1 - len * 0.5);
    parts.push(finger);
  }

  const thumb = new BoxGeometry(0.022, 0.022, 0.062);
  thumb.rotateY(-0.48 * side);
  thumb.translate(-0.048 * side, -0.004, -0.062);
  parts.push(thumb);

  return mergeGeometries(parts);
}

function buildBootGeometry(): BufferGeometry {
  const bootShaft = new CylinderGeometry(0.055, 0.052, 0.16, 10);
  bootShaft.rotateX(Math.PI / 2);
  bootShaft.translate(0, 0.01, -0.04);

  const foot = new BoxGeometry(0.11, 0.085, 0.25);
  foot.translate(0, -0.015, -0.14);

  const sole = new BoxGeometry(0.118, 0.026, 0.265);
  sole.translate(0, -0.055, -0.14);

  return mergeGeometries([bootShaft, foot, sole]);
}

function dampGroup(
  arm: Group,
  wrist: Group,
  target: LimbTarget,
  lambda: number,
  dt: number,
): void {
  arm.position.x = MathUtils.damp(arm.position.x, target.px, lambda, dt);
  arm.position.y = MathUtils.damp(arm.position.y, target.py, lambda, dt);
  arm.position.z = MathUtils.damp(arm.position.z, target.pz, lambda, dt);
  arm.rotation.x = MathUtils.damp(arm.rotation.x, target.rx, lambda, dt);
  arm.rotation.y = MathUtils.damp(arm.rotation.y, target.ry, lambda, dt);
  arm.rotation.z = MathUtils.damp(arm.rotation.z, target.rz, lambda, dt);
  wrist.rotation.x = MathUtils.damp(wrist.rotation.x, target.wx, lambda, dt);
  wrist.rotation.y = MathUtils.damp(wrist.rotation.y, target.wy, lambda, dt);
  wrist.rotation.z = MathUtils.damp(wrist.rotation.z, target.wz, lambda, dt);
}

function applyActionPose(
  leftTarget: LimbTarget,
  rightTarget: LimbTarget,
  input: RigUpdateInput,
  clock: number,
  breathY: number,
): void {
  const { combat, mode, speed, stoppingBullets } = input;

  if (mode === 'flying' && combat.action === 'idle' && !stoppingBullets) {
    const flyFactor = MathUtils.clamp(speed / 60, 0.2, 1);
    leftTarget.py = -0.21 + breathY;
    leftTarget.pz = -0.46 - 0.08 * flyFactor;
    leftTarget.rx = 0.06;
    leftTarget.ry = -0.12;
    rightTarget.py = -0.21 + breathY;
    rightTarget.pz = -0.46 - 0.08 * flyFactor;
    rightTarget.rx = 0.06;
    rightTarget.ry = 0.12;
  }

  if (stoppingBullets) {
    const tremor = Math.sin(clock * 34) * 0.0025;
    rightTarget.px = 0.09 + tremor;
    rightTarget.py = -0.09 - tremor;
    rightTarget.pz = -0.58;
    rightTarget.rx = 0.04;
    rightTarget.ry = 0.11;
    rightTarget.rz = -0.04;
    rightTarget.wx = 1.32;
    rightTarget.wy = 0;
    rightTarget.wz = 0;

    leftTarget.px = -0.22;
    leftTarget.py = -0.24;
    leftTarget.pz = -0.36;
    leftTarget.rx = 0.36;
    leftTarget.ry = -0.34;
    leftTarget.wx = 0.35;
    return;
  }

  if (combat.action === 'guard') {
    const parrySnap = combat.parryFlashTimer > 0 ? combat.parryFlashTimer / 0.28 : 0;
    leftTarget.px = -0.11 - parrySnap * 0.08;
    leftTarget.py = -0.13 + parrySnap * 0.05;
    leftTarget.pz = -0.44 - parrySnap * 0.06;
    leftTarget.rx = 0.62;
    leftTarget.ry = -0.52;
    leftTarget.rz = 0.38;
    leftTarget.wx = 0.45;
    leftTarget.wz = 0.15;

    rightTarget.px = 0.1 + parrySnap * 0.11;
    rightTarget.py = -0.11 + parrySnap * 0.07;
    rightTarget.pz = -0.47 - parrySnap * 0.08;
    rightTarget.rx = 0.68;
    rightTarget.ry = 0.56;
    rightTarget.rz = -0.42;
    rightTarget.wx = 0.52;
    rightTarget.wz = -0.15;
    return;
  }

  if (combat.action === 'punch') {
    const env = strikeReach(combat);
    if (combat.comboStep === 1) {
      leftTarget.px = MathUtils.lerp(-0.22, -0.03, env);
      leftTarget.py = -0.16 + env * 0.04;
      leftTarget.pz = -0.38 - env * 0.34;
      leftTarget.rx = 0.08;
      leftTarget.ry = -0.1;
      leftTarget.rz = 0.04;
      leftTarget.wz = 1.45;

      rightTarget.px = 0.16;
      rightTarget.py = -0.19;
      rightTarget.pz = -0.33;
      rightTarget.rx = 0.42;
    } else if (combat.comboStep === 2) {
      rightTarget.px = MathUtils.lerp(0.22, 0.03, env);
      rightTarget.py = -0.16 + env * 0.04;
      rightTarget.pz = -0.38 - env * 0.35;
      rightTarget.rx = 0.08;
      rightTarget.ry = 0.1;
      rightTarget.rz = -0.04;
      rightTarget.wz = -1.45;

      leftTarget.px = -0.16;
      leftTarget.py = -0.19;
      leftTarget.pz = -0.33;
      leftTarget.rx = 0.42;
    } else if (combat.comboStep === 3) {
      leftTarget.px = MathUtils.lerp(-0.26, 0.06, env);
      leftTarget.py = -0.13 + env * 0.03;
      leftTarget.pz = -0.38 - env * 0.31;
      leftTarget.rx = 0.14;
      leftTarget.ry = -0.35 + env * 0.52;
      leftTarget.wx = 0.85;
      leftTarget.wz = 0.45;

      rightTarget.px = 0.2;
      rightTarget.py = -0.22;
      rightTarget.pz = -0.32;
    } else {
      rightTarget.px = MathUtils.lerp(0.22, -0.05, env);
      rightTarget.py = -0.13 + env * 0.04;
      rightTarget.pz = -0.38 - env * 0.36;
      rightTarget.rx = 0.05;
      rightTarget.ry = 0.08 + env * 0.4;
      rightTarget.wx = 1.25;
      rightTarget.wz = -0.1;

      leftTarget.px = -0.16;
      leftTarget.py = -0.19;
      leftTarget.pz = -0.33;
      leftTarget.rx = 0.42;
    }
    return;
  }

  if (combat.action === 'kick') {
    leftTarget.px = -0.28;
    leftTarget.py = -0.2;
    leftTarget.pz = -0.28;
    leftTarget.rx = 0.42;
    rightTarget.px = 0.28;
    rightTarget.py = -0.2;
    rightTarget.pz = -0.28;
    rightTarget.rx = 0.42;
  }
}

export function createFirstPersonRig(aspect: number): FirstPersonRig {
  const scene = new Scene();
  const camera = new PerspectiveCamera(68, aspect, 0.03, 5);

  const hemi = new HemisphereLight(0xb8ffd6, 0x06100a, 0.85);
  scene.add(hemi);

  const keyLight = new DirectionalLight(0xd9ffe8, 1.55);
  keyLight.position.set(0.8, 1.6, 1.2);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0x39ff88, 0.75);
  rimLight.position.set(-1.1, 0.5, -0.8);
  scene.add(rimLight);

  const coatMat = new MeshStandardMaterial({
    color: 0x0b0f0d,
    roughness: 0.86,
    metalness: 0.08,
  });
  const trouserMat = coatMat.clone();
  const leatherMat = new MeshStandardMaterial({
    color: 0x121815,
    emissive: 0x082214,
    emissiveIntensity: 0.15,
    roughness: 0.34,
    metalness: 0.25,
  });

  const sleeveGeo = buildSleeveGeometry();
  const leftArm = new Group();
  const leftWrist = new Group();
  leftArm.add(new Mesh(sleeveGeo, coatMat));
  leftWrist.add(new Mesh(buildGloveGeometry(-1), leatherMat));
  leftArm.add(leftWrist);
  leftArm.position.set(-0.24, -0.25, -0.38);
  scene.add(leftArm);

  const rightArm = new Group();
  const rightWrist = new Group();
  rightArm.add(new Mesh(sleeveGeo, coatMat));
  rightWrist.add(new Mesh(buildGloveGeometry(1), leatherMat));
  rightArm.add(rightWrist);
  rightArm.position.set(0.24, -0.25, -0.38);
  scene.add(rightArm);

  const legGroup = new Group();
  const shinGeo = new CylinderGeometry(0.072, 0.084, 0.56, 12);
  shinGeo.rotateX(Math.PI / 2);
  shinGeo.translate(0, 0, 0.28);
  const legTrouser = new Mesh(shinGeo, trouserMat);
  const legBoot = new Mesh(buildBootGeometry(), leatherMat);
  legGroup.add(legTrouser, legBoot);
  legGroup.position.set(0.06, -0.58, -0.32);
  legGroup.visible = false;
  scene.add(legGroup);

  let clock = 0;
  let kickBlend = 0;

  function update(dt: number, input: RigUpdateInput): void {
    const safeDt = Math.max(0, dt);
    clock += safeDt * (1 + Math.min(2.2, input.speed / PLAYER.sprintSpeed));
    const { combat, mode, speed, wallSide, stoppingBullets } = input;

    const strideFactor =
      mode === 'ground' || mode === 'wallrun'
        ? MathUtils.clamp(speed / PLAYER.sprintSpeed, 0, 1.1)
        : 0;
    const breathY = Math.sin(clock * 1.9) * 0.008;
    const swing = Math.sin(clock * 5.2) * 0.038 * strideFactor;
    const wallTilt = mode === 'wallrun' ? wallSide * 0.14 : 0;

    const leftTarget: LimbTarget = {
      px: -0.24,
      py: -0.25 + breathY + swing * 0.6,
      pz: -0.38 - swing,
      rx: 0.22,
      ry: -0.24,
      rz: 0.12 + wallTilt,
      wx: 0.1,
      wy: 0,
      wz: 0.25,
    };

    const rightTarget: LimbTarget = {
      px: 0.24,
      py: -0.25 + breathY - swing * 0.6,
      pz: -0.38 + swing,
      rx: 0.22,
      ry: 0.24,
      rz: -0.12 + wallTilt,
      wx: 0.1,
      wy: 0,
      wz: -0.25,
    };

    applyActionPose(leftTarget, rightTarget, input, clock, breathY);

    const poseSpeed = combat.action === 'punch' || combat.action === 'kick' ? 28 : 16;
    dampGroup(leftArm, leftWrist, leftTarget, poseSpeed, safeDt);
    dampGroup(rightArm, rightWrist, rightTarget, poseSpeed, safeDt);

    const kickTarget = combat.action === 'kick' ? strikeReach(combat) : 0;
    kickBlend = MathUtils.damp(kickBlend, kickTarget, 24, safeDt);
    legGroup.visible = kickBlend > 0.02;
    if (legGroup.visible) {
      const roundhouse = combat.kickVariant === 'roundhouse';
      legGroup.position.set(
        0.04 - kickBlend * 0.03,
        MathUtils.lerp(-0.56, -0.17, kickBlend),
        MathUtils.lerp(-0.28, -0.78, kickBlend),
      );
      legGroup.rotation.set(
        MathUtils.lerp(0.65, 0.12, kickBlend),
        roundhouse ? MathUtils.lerp(1.2, 0, kickBlend) : -0.08 * kickBlend,
        -0.14 * kickBlend,
      );
    }

    const glow =
      combat.parryFlashTimer > 0
        ? 0.9
        : stoppingBullets
          ? 0.5
          : combat.counterWindowTimer > 0
            ? 0.4
            : 0.15;
    leatherMat.emissiveIntensity = MathUtils.damp(
      leatherMat.emissiveIntensity,
      glow,
      14,
      safeDt,
    );
  }

  function resize(nextAspect: number): void {
    camera.aspect = nextAspect;
    camera.updateProjectionMatrix();
  }

  function renderScene(renderer: WebGLRenderer): void {
    renderer.render(scene, camera);
  }

  function render(renderer: WebGLRenderer): void {
    renderer.clearDepth();
    renderScene(renderer);
  }

  function setOutfitColors(sleeve: Color, trouser: Color): void {
    coatMat.color.copy(sleeve);
    trouserMat.color.copy(trouser);
  }

  return {
    update,
    setOutfitColors,
    resize,
    render,
    renderScene,
  };
}
