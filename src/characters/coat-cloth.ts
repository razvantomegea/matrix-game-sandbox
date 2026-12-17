import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  type Object3D,
  Vector3,
} from 'three';

export const COAT_COLS = 16;
export const COAT_ROWS = 7;
export const COAT_SEGMENT = 0.113;
const SUBSTEP = 1 / 120;
const MAX_SUBSTEPS = 4;
const FRONT_SPLIT_RAD = (30 * Math.PI) / 180;
const ARC = Math.PI * 2 - FRONT_SPLIT_RAD;
const RX = 0.2;
const RZ = 0.14;
const GRAVITY = -9.81;
const DRAG = 6;
const WIND_CAP = 25;
const INERTIA = -0.3;
const MAX_DISP = 0.25;
const CONSTRAINT_ITERS = 4;

/** Capsule radii from the plan: thighs 0.1, calves 0.085, hip 0.18 (rows 1–2). */
export const CLOTH_HIP_RADIUS = 0.18;
export const CLOTH_THIGH_RADIUS = 0.1;
export const CLOTH_CALF_RADIUS = 0.085;

export interface Capsule {
  a: Vector3;
  b: Vector3;
  r: number;
}

export interface CoatCloth {
  pos: Float32Array;
  prev: Float32Array;
  cols: number;
  rows: number;
  mesh: Mesh;
  accumulator: number;
  phase: number;
}

export interface ClothStepInput {
  velocityLocal: Vector3;
  accelLocal: Vector3;
  yawRate: number;
  flight: number;
  legCapsules: readonly Capsule[];
  pins: Float32Array;
}

/** Dense xyz buffer written by reset/step; out-of-range reads are treated as 0. */
function at(buf: Float32Array, i: number): number {
  return buf[i] ?? 0;
}

function set3(buf: Float32Array, i: number, x: number, y: number, z: number): void {
  buf[i] = x;
  buf[i + 1] = y;
  buf[i + 2] = z;
}

function idx(c: number, r: number): number {
  return (r * COAT_COLS + c) * 3;
}

function pinEllipse(c: number, out: Float32Array, offset: number): void {
  const phi = -ARC / 2 + (c / (COAT_COLS - 1)) * ARC;
  out[offset] = RX * Math.sin(phi);
  out[offset + 1] = 0;
  out[offset + 2] = RZ * Math.cos(phi);
}

export function restPins(
  out: Float32Array = new Float32Array(COAT_COLS * 3),
): Float32Array {
  for (let c = 0; c < COAT_COLS; c += 1) pinEllipse(c, out, c * 3);
  return out;
}

function buildGeometry(): BufferGeometry {
  const geo = new BufferGeometry();
  const positions = new Float32Array(COAT_COLS * COAT_ROWS * 3);
  const indices: number[] = [];
  for (let r = 0; r < COAT_ROWS - 1; r += 1) {
    for (let c = 0; c < COAT_COLS - 1; c += 1) {
      const a = r * COAT_COLS + c;
      const b = a + 1;
      const d = a + COAT_COLS;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createCoatCloth(material: Material): CoatCloth {
  const mat =
    material instanceof MeshPhysicalMaterial
      ? material.clone()
      : new MeshPhysicalMaterial({ color: 0x0c0f0e });
  mat.side = DoubleSide;
  const mesh = new Mesh(buildGeometry(), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const count = COAT_COLS * COAT_ROWS * 3;
  const cloth: CoatCloth = {
    pos: new Float32Array(count),
    prev: new Float32Array(count),
    cols: COAT_COLS,
    rows: COAT_ROWS,
    mesh,
    accumulator: 0,
    phase: 0,
  };
  resetCoatCloth(cloth, restPins());
  return cloth;
}

export function resetCoatCloth(c: CoatCloth, pins: Float32Array): void {
  for (let r = 0; r < COAT_ROWS; r += 1) {
    for (let cIdx = 0; cIdx < COAT_COLS; cIdx += 1) {
      const i = idx(cIdx, r);
      const p = cIdx * 3;
      set3(c.pos, i, at(pins, p), at(pins, p + 1) - r * COAT_SEGMENT, at(pins, p + 2));
    }
  }
  c.prev.set(c.pos);
  c.accumulator = 0;
  c.phase = 0;
  writeCoatGeometry(c);
}

export function writeCoatGeometry(c: CoatCloth): void {
  const attr = c.mesh.geometry.getAttribute('position') as BufferAttribute;
  (attr.array as Float32Array).set(c.pos);
  attr.needsUpdate = true;
  c.mesh.geometry.computeVertexNormals();
}

const _windScratch = new Vector3();
const _accelScratch = new Vector3();
const _substepScratch = new Float32Array(COAT_COLS * COAT_ROWS * 3);
const _worldScratch = new Vector3();
const _pinLocal = restPins();

function softCapInto(v: Vector3, cap: number, out: Vector3): Vector3 {
  out.copy(v);
  const len = out.length();
  if (len < 1e-8) return out.set(0, 0, 0);
  const scaled = cap * Math.tanh(len / cap);
  return out.multiplyScalar(scaled / len);
}

function constrainDistance(
  pos: Float32Array,
  i: number,
  j: number,
  rest: number,
  mode: 'exact' | 'max',
): void {
  const dx = at(pos, j) - at(pos, i);
  const dy = at(pos, j + 1) - at(pos, i + 1);
  const dz = at(pos, j + 2) - at(pos, i + 2);
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-8) return;
  if (mode === 'max' && dist <= rest) return;
  const corr = ((dist - rest) / dist) * 0.5;
  pos[i] = at(pos, i) + dx * corr;
  pos[i + 1] = at(pos, i + 1) + dy * corr;
  pos[i + 2] = at(pos, i + 2) + dz * corr;
  pos[j] = at(pos, j) - dx * corr;
  pos[j + 1] = at(pos, j + 1) - dy * corr;
  pos[j + 2] = at(pos, j + 2) - dz * corr;
}

function pushOutCapsule(pos: Float32Array, i: number, cap: Capsule): void {
  const px = at(pos, i);
  const py = at(pos, i + 1);
  const pz = at(pos, i + 2);
  const abx = cap.b.x - cap.a.x;
  const aby = cap.b.y - cap.a.y;
  const abz = cap.b.z - cap.a.z;
  const apx = px - cap.a.x;
  const apy = py - cap.a.y;
  const apz = pz - cap.a.z;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = abLenSq > 1e-12 ? (apx * abx + apy * aby + apz * abz) / abLenSq : 0;
  t = Math.min(1, Math.max(0, t));
  const cx = cap.a.x + abx * t;
  const cy = cap.a.y + aby * t;
  const cz = cap.a.z + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= cap.r || dist < 1e-8) {
    if (dist < 1e-8) {
      set3(pos, i, cx, cy, cz + cap.r);
    }
    return;
  }
  const scale = cap.r / dist;
  set3(pos, i, cx + dx * scale, cy + dy * scale, cz + dz * scale);
}

function applyCapsules(pos: Float32Array, capsules: readonly Capsule[]): void {
  for (let r = 1; r < COAT_ROWS; r += 1) {
    for (let col = 0; col < COAT_COLS; col += 1) {
      const i = idx(col, r);
      for (const cap of capsules) {
        if (cap === capsules[0] && r > 2) continue;
        pushOutCapsule(pos, i, cap);
      }
    }
  }
}

function clampDisplacement(
  pos: Float32Array,
  start: Float32Array,
  i: number,
  maxDisp: number,
): void {
  const dx = at(pos, i) - at(start, i);
  const dy = at(pos, i + 1) - at(start, i + 1);
  const dz = at(pos, i + 2) - at(start, i + 2);
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= maxDisp) return;
  const s = maxDisp / dist;
  set3(
    pos,
    i,
    at(start, i) + dx * s,
    at(start, i + 1) + dy * s,
    at(start, i + 2) + dz * s,
  );
}

export function stepCoatCloth(c: CoatCloth, input: ClothStepInput, dt: number): void {
  if (dt <= 0) return;
  c.accumulator += dt;
  let steps = 0;
  _windScratch.copy(input.velocityLocal).negate();
  softCapInto(_windScratch, WIND_CAP, _windScratch);
  _accelScratch.copy(input.accelLocal);
  const yawRate = Math.min(20, Math.max(-20, input.yawRate));
  const yawSq = yawRate * yawRate;
  const scratch = _substepScratch;

  while (c.accumulator >= SUBSTEP && steps < MAX_SUBSTEPS) {
    c.accumulator -= SUBSTEP;
    steps += 1;
    c.phase += SUBSTEP * (8 + Math.min(16, input.velocityLocal.length()) * 0.4);
    scratch.set(c.pos);

    for (let r = 1; r < COAT_ROWS; r += 1) {
      for (let col = 0; col < COAT_COLS; col += 1) {
        const i = idx(col, r);
        const px = at(c.pos, i);
        const py = at(c.pos, i + 1);
        const pz = at(c.pos, i + 2);
        const vx = (px - at(c.prev, i)) / SUBSTEP;
        const vy = (py - at(c.prev, i + 1)) / SUBSTEP;
        const vz = (pz - at(c.prev, i + 2)) / SUBSTEP;

        let ax = DRAG * (_windScratch.x - vx) + INERTIA * _accelScratch.x;
        const ay = GRAVITY + DRAG * (_windScratch.y - vy) + INERTIA * _accelScratch.y;
        let az = DRAG * (_windScratch.z - vz) + INERTIA * _accelScratch.z;

        ax += yawSq * px;
        az += yawSq * pz;

        const flutter = 40 * input.flight * Math.sin(c.phase + 1.7 * col + 0.9 * r);
        const tangX = -pz;
        const tangZ = px;
        const tLen = Math.hypot(tangX, tangZ) || 1;
        ax += (tangX / tLen) * flutter;
        az += (tangZ / tLen) * flutter;

        const nx = px + (px - at(c.prev, i)) + ax * SUBSTEP * SUBSTEP;
        const ny = py + (py - at(c.prev, i + 1)) + ay * SUBSTEP * SUBSTEP;
        const nz = pz + (pz - at(c.prev, i + 2)) + az * SUBSTEP * SUBSTEP;
        set3(c.prev, i, px, py, pz);
        set3(c.pos, i, nx, ny, nz);
      }
    }

    for (let iter = 0; iter < CONSTRAINT_ITERS; iter += 1) {
      for (let col = 0; col < COAT_COLS; col += 1) {
        const p = col * 3;
        const i = idx(col, 0);
        set3(c.pos, i, at(input.pins, p), at(input.pins, p + 1), at(input.pins, p + 2));
        set3(c.prev, i, at(c.pos, i), at(c.pos, i + 1), at(c.pos, i + 2));
      }

      for (let r = 0; r < COAT_ROWS - 1; r += 1) {
        for (let col = 0; col < COAT_COLS; col += 1) {
          constrainDistance(c.pos, idx(col, r), idx(col, r + 1), COAT_SEGMENT, 'exact');
        }
      }

      for (let r = 1; r < COAT_ROWS; r += 1) {
        const maxDist = COAT_SEGMENT * (1 + 0.15 * (r / 6));
        for (let col = 0; col < COAT_COLS - 1; col += 1) {
          constrainDistance(c.pos, idx(col, r), idx(col + 1, r), maxDist, 'max');
        }
      }

      applyCapsules(c.pos, input.legCapsules);
    }

    for (let r = 1; r < COAT_ROWS; r += 1) {
      for (let col = 0; col < COAT_COLS; col += 1) {
        clampDisplacement(c.pos, scratch, idx(col, r), MAX_DISP);
      }
    }
    // Capsules after clamp so the displacement limit cannot leave particles inside.
    applyCapsules(c.pos, input.legCapsules);
  }

  if (steps > 0) writeCoatGeometry(c);
}

function jointPointToRoot(
  joint: Object3D,
  localY: number,
  root: Object3D,
  out: Vector3,
): void {
  _worldScratch.set(0, localY, 0);
  joint.localToWorld(_worldScratch);
  root.worldToLocal(_worldScratch);
  out.copy(_worldScratch);
}

export interface ClothLegJoints {
  hips: Object3D;
  leftUpLeg: Object3D;
  rightUpLeg: Object3D;
  leftLeg: Object3D;
  rightLeg: Object3D;
}

export function createLegCapsules(): Capsule[] {
  return [
    { a: new Vector3(), b: new Vector3(), r: CLOTH_HIP_RADIUS },
    { a: new Vector3(), b: new Vector3(), r: CLOTH_THIGH_RADIUS },
    { a: new Vector3(), b: new Vector3(), r: CLOTH_THIGH_RADIUS },
    { a: new Vector3(), b: new Vector3(), r: CLOTH_CALF_RADIUS },
    { a: new Vector3(), b: new Vector3(), r: CLOTH_CALF_RADIUS },
  ];
}

export function fillLegCapsules(
  joints: ClothLegJoints,
  root: Object3D,
  capsules: Capsule[],
): void {
  const hip = capsules[0];
  const leftThigh = capsules[1];
  const rightThigh = capsules[2];
  const leftCalf = capsules[3];
  const rightCalf = capsules[4];
  if (!hip || !leftThigh || !rightThigh || !leftCalf || !rightCalf) return;

  jointPointToRoot(joints.hips, 0, root, hip.a);
  jointPointToRoot(joints.hips, -0.08, root, hip.b);

  jointPointToRoot(joints.leftUpLeg, 0, root, leftThigh.a);
  jointPointToRoot(joints.leftUpLeg, -0.4, root, leftThigh.b);
  jointPointToRoot(joints.rightUpLeg, 0, root, rightThigh.a);
  jointPointToRoot(joints.rightUpLeg, -0.4, root, rightThigh.b);

  jointPointToRoot(joints.leftLeg, 0, root, leftCalf.a);
  jointPointToRoot(joints.leftLeg, -0.4, root, leftCalf.b);
  jointPointToRoot(joints.rightLeg, 0, root, rightCalf.a);
  jointPointToRoot(joints.rightLeg, -0.4, root, rightCalf.b);
}

export function fillCoatPins(hips: Object3D, root: Object3D, out: Float32Array): void {
  for (let c = 0; c < _pinLocal.length; c += 3) {
    _worldScratch.set(at(_pinLocal, c), at(_pinLocal, c + 1), at(_pinLocal, c + 2));
    hips.localToWorld(_worldScratch);
    root.worldToLocal(_worldScratch);
    out[c] = _worldScratch.x;
    out[c + 1] = _worldScratch.y;
    out[c + 2] = _worldScratch.z;
  }
}

const _velLocal = new Vector3();
const _accelLocal = new Vector3();

function velocityToLocal(vel: Vector3, yaw: number, out: Vector3): void {
  const c = Math.cos(-yaw);
  const s = Math.sin(-yaw);
  out.set(vel.x * c - vel.z * s, vel.y, vel.x * s + vel.z * c);
}

/** Pin/capsule fill + Verlet step for one actor frame. Updates `prevVelLocal` in place. */
export function stepActorCoat(args: {
  coat: CoatCloth;
  joints: ClothLegJoints;
  root: Object3D;
  capsules: Capsule[];
  pins: Float32Array;
  vel: Vector3 | undefined;
  yaw: number;
  verticalVel: number;
  horizontalSpeed: number;
  yawDelta: number;
  flight: number;
  dt: number;
  prevVelLocal: Vector3;
  hasPrevVel: boolean;
}): boolean {
  const { coat, joints, root, capsules, pins, dt } = args;
  root.updateWorldMatrix(true, true);
  fillCoatPins(joints.hips, root, pins);
  fillLegCapsules(joints, root, capsules);

  if (args.vel) velocityToLocal(args.vel, args.yaw, _velLocal);
  else _velLocal.set(0, args.verticalVel, -args.horizontalSpeed);

  if (args.hasPrevVel && dt > 0) {
    _accelLocal.copy(_velLocal).sub(args.prevVelLocal);
    const dv = _accelLocal.length();
    if (dv > 30) _accelLocal.set(0, 0, 0);
    else {
      _accelLocal.divideScalar(dt);
      const aLen = _accelLocal.length();
      if (aLen > 60) _accelLocal.multiplyScalar(60 / aLen);
    }
  } else {
    _accelLocal.set(0, 0, 0);
  }
  args.prevVelLocal.copy(_velLocal);

  const yawRate = dt > 0 ? Math.min(20, Math.max(-20, args.yawDelta / dt)) : 0;
  stepCoatCloth(
    coat,
    {
      velocityLocal: _velLocal,
      accelLocal: _accelLocal,
      yawRate,
      flight: args.flight,
      legCapsules: capsules,
      pins,
    },
    dt,
  );
  return true;
}
