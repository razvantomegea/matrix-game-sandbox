import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  type Material,
  Mesh,
  SphereGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHandMeshes, type HandMeshes } from './human-hands';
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
  leftHand: HandMeshes;
  rightHand: HandMeshes;
}

export const BASE_HEIGHT = 1.78;
const HIPS_HEIGHT = 0.94;
export const HIPS_HEIGHT_RATIO = HIPS_HEIGHT / BASE_HEIGHT;
/** Local hip→knee and knee→foot sample lengths (unscaled mesh). */
export const THIGH_BONE_LEN = 0.44;
export const SHIN_FOOT_LEN = 0.42;
export const MESH_LEG_LEN = THIGH_BONE_LEN + SHIN_FOOT_LEN;

function capsule(
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  return new CapsuleGeometry(r, len, 3, 8).translate(x, y, z);
}

function ellipsoid(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  wSeg = 10,
  hSeg = 8,
): BufferGeometry {
  return new SphereGeometry(1, wSeg, hSeg).scale(rx, ry, rz).translate(x, y, z);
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

function lathe(profile: readonly [number, number][], segments = 10): BufferGeometry {
  return new LatheGeometry(
    profile.map(([x, y]) => new Vector2(x, y)),
    segments,
  );
}

function joint(parent: Group, x: number, y: number, z: number): Group {
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function addMerged(parent: Group, material: Material, parts: BufferGeometry[]): void {
  const geo = mergeGeometries(parts);
  if (!geo) throw new Error('addMerged mergeGeometries returned null');
  const mesh = new Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function torsoLathe(ribcage: number, waist: number, h: number): BufferGeometry {
  return lathe(
    [
      [waist * 0.92, 0],
      [waist, h * 0.2],
      [(ribcage + waist) * 0.5, h * 0.45],
      [ribcage, h * 0.75],
      [ribcage * 0.95, h],
    ],
    10,
  );
}

function trouserLathe(side: -1 | 1): BufferGeometry {
  const g = lathe(
    [
      [0.08, 0],
      [0.085, -0.12],
      [0.078, -0.28],
      [0.07, -0.4],
    ],
    8,
  );
  g.translate(side * 0.02, 0, 0);
  return g;
}

function heeledBoot(): BufferGeometry {
  const merged = mergeGeometries([
    box(0.095, 0.055, 0.22, 0, -0.41, -0.03),
    box(0.08, 0.04, 0.08, 0, -0.445, 0.08),
    box(0.07, 0.035, 0.05, 0, -0.47, 0.1),
  ]);
  if (!merged) throw new Error('heeledBoot mergeGeometries returned null');
  return merged;
}

function headSculpt(): BufferGeometry[] {
  return [
    ellipsoid(0.082, 0.105, 0.095, 0, 0.09, 0, 12, 10),
    ellipsoid(0.07, 0.04, 0.06, 0, 0.015, -0.02, 8, 6),
    ellipsoid(0.028, 0.022, 0.032, 0, 0.055, -0.09, 8, 6),
    ellipsoid(0.014, 0.012, 0.02, 0, 0.078, -0.1, 6, 5),
    ellipsoid(0.022, 0.01, 0.012, -0.03, 0.115, -0.07, 6, 4),
    ellipsoid(0.022, 0.01, 0.012, 0.03, 0.115, -0.07, 6, 4),
    ellipsoid(0.016, 0.028, 0.012, -0.086, 0.088, 0.005, 6, 5),
    ellipsoid(0.016, 0.028, 0.012, 0.086, 0.088, 0.005, 6, 5),
  ];
}

function hairSculpt(): BufferGeometry[] {
  return [
    new SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)
      .scale(0.09, 0.112, 0.105)
      .translate(0, 0.1, 0.006),
    ellipsoid(0.04, 0.03, 0.035, -0.05, 0.12, 0.02, 8, 6),
    ellipsoid(0.04, 0.03, 0.035, 0.05, 0.12, 0.02, 8, 6),
    ellipsoid(0.055, 0.035, 0.04, 0, 0.13, 0.04, 8, 6),
  ];
}

function chestShell(
  profile: readonly [number, number][],
  fromTurn: number,
  toTurn: number,
  swell = 0,
): BufferGeometry {
  return new LatheGeometry(
    profile.map(([radius, y]) => new Vector2(radius + swell, y)),
    12,
    fromTurn * Math.PI,
    (toTurn - fromTurn) * Math.PI,
  );
}

const COURIER_FLAP: readonly [number, number][] = [
  [0.1353, -0.02],
  [0.147, 0.024],
  [0.1706, 0.079],
  [0.1943, 0.145],
  [0.1845, 0.2],
];

const COURIER_HEM: readonly [number, number][] = [
  [0.178, -0.16],
  [0.16, -0.02],
];

function courierHair(): BufferGeometry[] {
  return [
    ellipsoid(0.084, 0.05, 0.095, 0, 0.165, 0.005),
    ellipsoid(0.05, 0.035, 0.07, 0.035, 0.19, -0.02),
    ellipsoid(0.03, 0.028, 0.045, 0.06, 0.165, -0.06),
  ];
}

function coatUpperParts(hasCoatTails: boolean): {
  collar: BufferGeometry[];
  chestCoat: BufferGeometry[];
  buttons: BufferGeometry[];
  sleeves: (side: -1 | 1) => BufferGeometry[];
} {
  const collar = [
    new CylinderGeometry(0.06, 0.062, 0.045, 12).translate(0, 0.02, 0),
    box(0.12, 0.035, 0.02, 0, 0.035, -0.055),
  ];
  const chestCoat = [
    torsoLathe(0.185, 0.14, 0.22).translate(0, -0.02, 0),
    box(0.012, 0.2, 0.01, -0.02, 0.06, -0.12),
    box(0.012, 0.2, 0.01, 0.025, 0.06, -0.12),
  ];
  const buttons: BufferGeometry[] = [];
  if (hasCoatTails) {
    for (let i = 0; i < 3; i += 1) {
      const y = 0.14 - i * 0.055;
      buttons.push(
        new SphereGeometry(0.008, 6, 4).translate(-0.035, y, -0.125),
        new SphereGeometry(0.008, 6, 4).translate(0.01, y, -0.125),
      );
    }
  }
  const sleeves = (side: -1 | 1): BufferGeometry[] => [
    capsule(0.05, 0.2, 0, -0.15, 0),
    ellipsoid(0.07, 0.072, 0.07, 0, 0, 0, 8, 6),
    new CylinderGeometry(0.052, 0.048, 0.04, 8).translate(side * 0.01, -0.08, 0),
  ];
  return { collar, chestCoat, buttons, sleeves };
}

export function buildProceduralHumanoidMesh(options: {
  materials: HumanoidMaterialSet;
  height: number;
  hasCoatTails: boolean;
  hasSunglasses: boolean;
  outfit?: 'standard' | 'courier';
}): ProceduralHumanoidJoints {
  const { materials: m, hasCoatTails, hasSunglasses } = options;
  const courier = options.outfit === 'courier';
  const root = new Group();
  root.scale.setScalar(options.height / BASE_HEIGHT);
  const coat = coatUpperParts(hasCoatTails);

  const hips = joint(root, 0, HIPS_HEIGHT, 0);
  addMerged(hips, hasCoatTails ? m.coat : m.trouser, [
    lathe(
      [
        [0.14, -0.02],
        [0.17, 0.02],
        [0.16, 0.08],
        [0.12, 0.12],
      ],
      10,
    ),
  ]);
  addMerged(hips, m.leather, [box(0.31, 0.035, 0.2, 0, 0.07, 0)]);

  const spine = joint(hips, 0, 0.08, 0);
  addMerged(spine, m.coat, [torsoLathe(0.155, 0.13, 0.14).translate(0, 0, 0)]);

  const chest = joint(spine, 0, 0.16, 0);
  addMerged(chest, m.coat, [...coat.chestCoat, ...coat.buttons]);
  if (courier) {
    addMerged(chest, m.coat, [
      chestShell(COURIER_FLAP, 0.55, 1.12),
      chestShell(COURIER_HEM, 0.35, 1),
    ]);
    addMerged(chest, m.accent, [chestShell(COURIER_FLAP, 1.1, 1.14, 0.004)]);
  } else {
    addMerged(chest, m.shirt, [box(0.07, 0.2, 0.012, 0, 0.08, -0.117)]);
    addMerged(chest, m.accent, [box(0.03, 0.2, 0.008, 0, 0.04, -0.123)]);
  }

  const neck = joint(chest, 0, 0.2, 0);
  addMerged(neck, m.skin, [
    new CylinderGeometry(0.042, 0.048, 0.1, 10).translate(0, 0.04, 0),
  ]);
  if (hasCoatTails) {
    addMerged(neck, m.coat, coat.collar);
  } else if (courier) {
    addMerged(neck, m.coat, [
      new CylinderGeometry(0.066, 0.07, 0.05, 12).translate(0, 0.02, 0),
      box(0.07, 0.06, 0.018, 0.045, 0.045, -0.045, -0.2),
    ]);
  } else {
    addMerged(neck, m.shirt, [
      new CylinderGeometry(0.058, 0.062, 0.03, 12).translate(0, 0.005, 0),
    ]);
  }

  const head = joint(neck, 0, 0.09, 0);
  addMerged(head, m.skin, headSculpt());
  addMerged(head, m.hair, courier ? courierHair() : hairSculpt());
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
      ellipsoid(0.012, 0.007, 0.006, -0.032, 0.1, -0.098, 6, 4),
      ellipsoid(0.012, 0.007, 0.006, 0.032, 0.1, -0.098, 6, 4),
    ]);
  }

  const arm = (side: -1 | 1): { arm: Group; foreArm: Group; hand: HandMeshes } => {
    const upper = joint(chest, side * 0.2, 0.13, 0);
    addMerged(upper, m.coat, coat.sleeves(side));
    const fore = joint(upper, 0, -0.29, 0);
    addMerged(fore, m.coat, [capsule(0.04, 0.17, 0, -0.13, 0)]);
    addMerged(
      fore,
      m.shirt,
      courier
        ? [-0.1, -0.145, -0.19, -0.235].map((y) =>
            new CylinderGeometry(0.046, 0.046, 0.022, 8).translate(0, y, 0),
          )
        : [new CylinderGeometry(0.043, 0.043, 0.02, 8).translate(0, -0.25, 0)],
    );
    const hand = createHandMeshes(side, m.skin);
    fore.add(hand.open, hand.fist);
    return { arm: upper, foreArm: fore, hand };
  };
  const left = arm(-1);
  const right = arm(1);

  const leg = (side: -1 | 1): { upLeg: Group; leg: Group } => {
    const upper = joint(hips, side * 0.095, -0.04, 0);
    addMerged(upper, m.trouser, [trouserLathe(side), capsule(0.072, 0.22, 0, -0.2, 0)]);
    if (courier && side === 1) {
      addMerged(upper, m.leather, [
        new CylinderGeometry(0.092, 0.09, 0.03, 10).translate(0.02, -0.2, 0),
      ]);
    }
    const lower = joint(upper, 0, -THIGH_BONE_LEN, 0);
    addMerged(lower, m.trouser, [
      lathe(
        [
          [0.06, 0],
          [0.058, -0.15],
          [0.052, -0.32],
        ],
        8,
      ),
    ]);
    addMerged(lower, m.leather, [heeledBoot()]);
    return { upLeg: upper, leg: lower };
  };
  const leftLeg = leg(-1);
  const rightLeg = leg(1);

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
    leftHand: left.hand,
    rightHand: right.hand,
  };
}
