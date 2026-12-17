import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  type Material,
  Mesh,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HumanoidMaterialSet } from './materials';

export interface ProceduralHumanoidJoints {
  root: Group;
  hips: Group;
  spine: Group;
  chest: Group;
  neck: Group;
  head: Group;
  leftArm: Group;
  leftForeArm: Group;
  rightArm: Group;
  rightForeArm: Group;
  leftUpLeg: Group;
  leftLeg: Group;
  rightUpLeg: Group;
  rightLeg: Group;
  coatPanels: [Group, Group, Group] | null;
}

export const BASE_HEIGHT = 1.78;
const HIPS_HEIGHT = 0.94;
export const HIPS_HEIGHT_RATIO = HIPS_HEIGHT / BASE_HEIGHT;

function capsule(
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  return new CapsuleGeometry(r, len, 4, 10).translate(x, y, z);
}

function ellipsoid(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  return new SphereGeometry(1, 14, 10).scale(rx, ry, rz).translate(x, y, z);
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0,
): BufferGeometry {
  return new BoxGeometry(w, h, d).rotateZ(rotZ).translate(x, y, z);
}

function joint(parent: Group, x: number, y: number, z: number): Group {
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function addMerged(parent: Group, material: Material, parts: BufferGeometry[]): void {
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

export function buildProceduralHumanoidMesh(options: {
  materials: HumanoidMaterialSet;
  height: number;
  hasCoatTails: boolean;
  hasSunglasses: boolean;
}): ProceduralHumanoidJoints {
  const { materials: m, hasCoatTails, hasSunglasses } = options;
  const root = new Group();
  root.scale.setScalar(options.height / BASE_HEIGHT);

  const hips = joint(root, 0, HIPS_HEIGHT, 0);
  addMerged(hips, hasCoatTails ? m.coat : m.trouser, [
    ellipsoid(0.17, 0.1, 0.11, 0, 0, 0),
  ]);
  addMerged(hips, m.leather, [box(0.31, 0.035, 0.2, 0, 0.07, 0)]);

  const spine = joint(hips, 0, 0.08, 0);
  addMerged(spine, m.coat, [ellipsoid(0.15, 0.12, 0.095, 0, 0.06, 0)]);

  const chest = joint(spine, 0, 0.16, 0);
  addMerged(chest, m.coat, [ellipsoid(0.185, 0.16, 0.115, 0, 0.06, 0)]);
  addMerged(chest, m.shirt, [box(0.07, 0.2, 0.012, 0, 0.08, -0.117)]);
  addMerged(chest, m.accent, [box(0.03, 0.2, 0.008, 0, 0.04, -0.123)]);
  addMerged(chest, m.coat, [
    box(0.05, 0.2, 0.014, -0.06, 0.07, -0.113, 0.26),
    box(0.05, 0.2, 0.014, 0.06, 0.07, -0.113, -0.26),
  ]);

  const neck = joint(chest, 0, 0.2, 0);
  addMerged(neck, m.skin, [
    new CylinderGeometry(0.045, 0.05, 0.1, 10).translate(0, 0.04, 0),
  ]);
  addMerged(neck, m.shirt, [
    new CylinderGeometry(0.058, 0.062, 0.03, 12).translate(0, 0.005, 0),
  ]);

  const head = joint(neck, 0, 0.09, 0);
  addMerged(head, m.skin, [
    ellipsoid(0.085, 0.11, 0.1, 0, 0.09, 0),
    ellipsoid(0.08, 0.05, 0.085, 0, 0.02, -0.018),
    ellipsoid(0.018, 0.03, 0.025, 0, 0.075, -0.098),
    ellipsoid(0.014, 0.026, 0.012, -0.088, 0.09, 0),
    ellipsoid(0.014, 0.026, 0.012, 0.088, 0.09, 0),
  ]);
  addMerged(head, m.hair, [
    new SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)
      .scale(0.092, 0.115, 0.108)
      .translate(0, 0.095, 0.008),
  ]);
  if (hasSunglasses) {
    addMerged(head, m.glasses, [
      box(0.042, 0.03, 0.012, -0.03, 0.1, -0.104),
      box(0.042, 0.03, 0.012, 0.03, 0.1, -0.104),
      box(0.02, 0.008, 0.01, 0, 0.108, -0.104),
      box(0.004, 0.006, 0.08, -0.07, 0.108, -0.06),
      box(0.004, 0.006, 0.08, 0.07, 0.108, -0.06),
    ]);
  } else {
    addMerged(head, m.hair, [
      ellipsoid(0.012, 0.007, 0.006, -0.032, 0.1, -0.098),
      ellipsoid(0.012, 0.007, 0.006, 0.032, 0.1, -0.098),
    ]);
  }

  const arm = (side: -1 | 1): { arm: Group; foreArm: Group } => {
    const upper = joint(chest, side * 0.2, 0.13, 0);
    addMerged(upper, m.coat, [
      capsule(0.048, 0.2, 0, -0.15, 0),
      ellipsoid(0.066, 0.07, 0.066, 0, 0, 0),
    ]);
    const fore = joint(upper, 0, -0.29, 0);
    addMerged(fore, m.coat, [capsule(0.04, 0.17, 0, -0.13, 0)]);
    addMerged(fore, m.shirt, [
      new CylinderGeometry(0.043, 0.043, 0.02, 10).translate(0, -0.25, 0),
    ]);
    addMerged(fore, m.skin, [
      box(0.06, 0.09, 0.026, 0, -0.31, 0),
      box(0.016, 0.05, 0.02, side * -0.036, -0.295, -0.012),
    ]);
    return { arm: upper, foreArm: fore };
  };
  const left = arm(-1);
  const right = arm(1);

  const leg = (side: -1 | 1): { upLeg: Group; leg: Group } => {
    const upper = joint(hips, side * 0.095, -0.04, 0);
    addMerged(upper, m.trouser, [capsule(0.075, 0.3, 0, -0.22, 0)]);
    const lower = joint(upper, 0, -0.44, 0);
    addMerged(lower, m.trouser, [capsule(0.058, 0.27, 0, -0.2, 0)]);
    addMerged(lower, m.leather, [box(0.1, 0.07, 0.27, 0, -0.425, -0.05)]);
    return { upLeg: upper, leg: lower };
  };
  const leftLeg = leg(-1);
  const rightLeg = leg(1);

  let coatPanels: ProceduralHumanoidJoints['coatPanels'] = null;
  if (hasCoatTails) {
    const back = joint(hips, 0, -0.02, 0.09);
    addMerged(back, m.coat, [box(0.3, 0.68, 0.025, 0, -0.34, 0)]);
    const leftPanel = joint(hips, -0.19, -0.02, 0.02);
    addMerged(leftPanel, m.coat, [box(0.025, 0.66, 0.2, 0, -0.33, 0)]);
    const rightPanel = joint(hips, 0.19, -0.02, 0.02);
    addMerged(rightPanel, m.coat, [box(0.025, 0.66, 0.2, 0, -0.33, 0)]);
    coatPanels = [back, leftPanel, rightPanel];
  }

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftArm: left.arm,
    leftForeArm: left.foreArm,
    rightArm: right.arm,
    rightForeArm: right.foreArm,
    leftUpLeg: leftLeg.upLeg,
    leftLeg: leftLeg.leg,
    rightUpLeg: rightLeg.upLeg,
    rightLeg: rightLeg.leg,
    coatPanels,
  };
}
