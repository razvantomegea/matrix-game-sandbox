import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  type Scene,
  TorusGeometry,
  Vector3,
} from 'three';
import { CODE_VISION, PROJECTILE } from './config';
import type { ProjectileSystem } from './projectiles';

const MAX_RIPPLES = 56;
const RIPPLE_DURATION = 0.55;
const BULLET_AXIS = new Vector3(0, 1, 0);
const TORUS_AXIS = new Vector3(0, 0, 1);
const ZERO_SCALE = new Vector3(0, 0, 0);
const TRACER_STRETCH = 5;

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
  setTracerBlend(blend: number): void;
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
  bulletMesh.layers.enable(CODE_VISION.layer);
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

  const tmpMatrix = new Matrix4();
  const tmpQuat = new Quaternion();
  const tracerScale = new Vector3(1, 1, 1);

  function setTracerBlend(blend: number): void {
    const clamped = Math.min(1, Math.max(0, blend));
    tracerScale.set(1, 1 + TRACER_STRETCH * clamped, 1);
  }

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
      tmpMatrix.compose(slot.pos, tmpQuat, tracerScale);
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

  return {
    spawnRipple,
    sync,
    setTracerBlend,
  };
}
