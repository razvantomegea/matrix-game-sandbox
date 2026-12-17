import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  type Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { DummyState } from './combat';
import { COMBAT, PROJECTILE } from './config';
import type { ProjectileSystem } from './projectiles';

const MAX_RIPPLES = 56;
const RIPPLE_DURATION = 0.55;
const BULLET_AXIS = new Vector3(0, 1, 0);
const TORUS_AXIS = new Vector3(0, 0, 1);
const ZERO_SCALE = new Vector3(0, 0, 0);
const UNIT_SCALE = new Vector3(1, 1, 1);

interface RippleSlot {
  mesh: Mesh;
  material: MeshBasicMaterial;
  active: boolean;
  age: number;
  maxScale: number;
}

export interface ProjectileFx {
  spawnRipple(pos: Vector3, dir: Vector3, slowIntensity: number): void;
  sync(system: ProjectileSystem, worldDt: number): void;
  updateDummy(dummy: DummyState): void;
}

export function createProjectileFx(scene: Scene): ProjectileFx {
  const bulletGeometry = new CylinderGeometry(0.018, 0.022, 0.14, 8);
  const bulletMaterial = new MeshStandardMaterial({
    color: 0xf4cf72,
    emissive: 0x5eff9e,
    emissiveIntensity: 0.45,
    metalness: 0.85,
    roughness: 0.25,
  });
  const bulletMesh = new InstancedMesh(
    bulletGeometry,
    bulletMaterial,
    PROJECTILE.maxCount,
  );
  bulletMesh.frustumCulled = false;
  const hiddenMatrix = new Matrix4().compose(
    new Vector3(0, -100, 0),
    new Quaternion(),
    ZERO_SCALE,
  );
  for (let i = 0; i < PROJECTILE.maxCount; i += 1) {
    bulletMesh.setMatrixAt(i, hiddenMatrix);
  }
  bulletMesh.instanceMatrix.needsUpdate = true;
  scene.add(bulletMesh);

  const rippleGeometry = new TorusGeometry(0.22, 0.014, 8, 24);
  const ripples: RippleSlot[] = [];
  let rippleCursor = 0;
  for (let i = 0; i < MAX_RIPPLES; i += 1) {
    const material = new MeshBasicMaterial({
      color: 0x9effc8,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new Mesh(rippleGeometry, material);
    mesh.visible = false;
    scene.add(mesh);
    ripples.push({
      mesh,
      material,
      active: false,
      age: 0,
      maxScale: 1.6,
    });
  }

  const dummyGroup = new Group();
  dummyGroup.position.set(0, 0, COMBAT.dummyZ);

  const baseMat = new MeshStandardMaterial({
    color: 0x1a221d,
    roughness: 0.7,
    metalness: 0.5,
  });
  const bodyMat = new MeshStandardMaterial({
    color: 0x141d18,
    emissive: 0x0b2a19,
    emissiveIntensity: 0.35,
    roughness: 0.55,
    metalness: 0.2,
  });
  const visorMat = new MeshBasicMaterial({ color: 0x39ff88 });

  const baseMesh = new Mesh(new CylinderGeometry(0.45, 0.52, 0.08, 16), baseMat);
  baseMesh.position.y = 0.04;
  baseMesh.receiveShadow = true;
  dummyGroup.add(baseMesh);

  const pivotGroup = new Group();
  dummyGroup.add(pivotGroup);

  const postMesh = new Mesh(new CylinderGeometry(0.06, 0.07, 0.9, 10), baseMat);
  postMesh.position.y = 0.48;
  postMesh.castShadow = true;
  pivotGroup.add(postMesh);

  const torsoMesh = new Mesh(new BoxGeometry(0.48, 0.72, 0.28), bodyMat);
  torsoMesh.position.y = 1.22;
  torsoMesh.castShadow = true;
  pivotGroup.add(torsoMesh);

  const headMesh = new Mesh(new SphereGeometry(0.16, 14, 12), bodyMat);
  headMesh.position.y = 1.74;
  headMesh.castShadow = true;
  pivotGroup.add(headMesh);

  const visorMesh = new Mesh(new BoxGeometry(0.24, 0.05, 0.06), visorMat);
  visorMesh.position.set(0, 1.75, 0.14);
  pivotGroup.add(visorMesh);

  const armMesh = new Mesh(new BoxGeometry(0.11, 0.11, 0.52), baseMat);
  armMesh.position.set(0.28, 1.42, 0.24);
  armMesh.castShadow = true;
  pivotGroup.add(armMesh);

  scene.add(dummyGroup);

  const tmpMatrix = new Matrix4();
  const tmpQuat = new Quaternion();

  function spawnRipple(pos: Vector3, dir: Vector3, slowIntensity: number): void {
    const slot = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % ripples.length;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.age = 0;
    slot.maxScale = 1.1 + slowIntensity * 1.4;
    slot.mesh.position.copy(pos);
    slot.mesh.quaternion.setFromUnitVectors(TORUS_AXIS, dir);
    slot.mesh.scale.setScalar(0.25);
    slot.material.opacity = 0.28 + slowIntensity * 0.52;
    slot.mesh.visible = true;
  }

  function sync(system: ProjectileSystem, worldDt: number): void {
    for (let i = 0; i < system.slots.length; i += 1) {
      const slot = system.slots[i];
      if (!slot || slot.state === 'dead') {
        bulletMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      tmpQuat.setFromUnitVectors(BULLET_AXIS, slot.dir);
      tmpMatrix.compose(slot.pos, tmpQuat, UNIT_SCALE);
      bulletMesh.setMatrixAt(i, tmpMatrix);
    }
    bulletMesh.instanceMatrix.needsUpdate = true;

    for (const slot of ripples) {
      if (!slot.active) {
        continue;
      }
      slot.age += worldDt;
      const t = Math.min(1, slot.age / RIPPLE_DURATION);
      const scale = 0.25 + (slot.maxScale - 0.25) * t;
      slot.mesh.scale.setScalar(scale);
      slot.material.opacity = (1 - t) * (1 - t) * 0.72;
      if (t >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }
  }

  function updateDummy(dummy: DummyState): void {
    dummyGroup.position.copy(dummy.pos);
    const displacementX = dummy.pos.x - dummy.anchor.x;
    const displacementZ = dummy.pos.z - dummy.anchor.z;
    pivotGroup.rotation.x = Math.max(-0.55, Math.min(0.55, displacementZ * 0.35));
    pivotGroup.rotation.z = Math.max(-0.55, Math.min(0.55, -displacementX * 0.35));

    const flash = dummy.hitFlashTimer > 0 ? dummy.hitFlashTimer / 0.18 : 0;
    bodyMat.emissive.setHex(flash > 0 ? 0x6dffaa : 0x0b2a19);
    bodyMat.emissiveIntensity = 0.35 + flash * 1.6;
  }

  return {
    spawnRipple,
    sync,
    updateDummy,
  };
}
