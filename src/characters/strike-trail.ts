import {
  BufferAttribute,
  BufferGeometry,
  type Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Vector3,
} from 'three';
import type { NeoRenderMode } from '../camera';
import type { CombatState } from '../combat';
import { COMBAT } from '../config';
import { strikeKinematics } from '../strike-motion';

const SAMPLE_COUNT = 10;
const FADE_SEC = 0.12;
const _prox = new Vector3();
const _dist = new Vector3();
const _invRoot = new Matrix4();
const _tmp = new Vector3();

export interface StrikeTrail {
  mesh: Mesh;
  samples: Float32Array;
  count: number;
  fade: number;
  limb: 'arm' | 'leg' | null;
  prevPhase: CombatState['phase'];
  clear(): void;
}

export function createStrikeTrail(): StrikeTrail {
  const positions = new Float32Array(SAMPLE_COUNT * 2 * 3);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  const indices: number[] = [];
  for (let i = 0; i < SAMPLE_COUNT - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  geo.setIndex(indices);
  const material = new MeshBasicMaterial({
    color: 0x0b0f0d,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;

  const trail: StrikeTrail = {
    mesh,
    samples: new Float32Array(SAMPLE_COUNT * 6),
    count: 0,
    fade: 0,
    limb: null,
    prevPhase: 'none',
    clear() {
      trail.count = 0;
      trail.fade = 0;
      trail.limb = null;
      mesh.visible = false;
      material.opacity = 0.22;
    },
  };
  return trail;
}

function shouldEmit(combat: CombatState | undefined): boolean {
  if (!combat || combat.phase === 'none') return false;
  const kin = strikeKinematics(combat);
  if (kin.stage !== 'snap' && kin.stage !== 'hold') return false;
  if (combat.action === 'kick') return true;
  return combat.action === 'punch' && combat.comboStep >= COMBAT.comboSteps;
}

function samplePoint(joint: Object3D, localY: number, out: Vector3): void {
  _tmp.set(0, localY, 0);
  joint.localToWorld(_tmp);
  out.copy(_tmp);
}

function writeRibbon(trail: StrikeTrail, root: Object3D): void {
  const attr = trail.mesh.geometry.getAttribute('position') as BufferAttribute;
  const arr = attr.array as Float32Array;
  _invRoot.copy(root.matrixWorld).invert();
  for (let i = 0; i < trail.count; i += 1) {
    const s = i * 6;
    _tmp.set(
      arrAt(trail.samples, s),
      arrAt(trail.samples, s + 1),
      arrAt(trail.samples, s + 2),
    );
    _tmp.applyMatrix4(_invRoot);
    arr[i * 6] = _tmp.x;
    arr[i * 6 + 1] = _tmp.y;
    arr[i * 6 + 2] = _tmp.z;
    _tmp.set(
      arrAt(trail.samples, s + 3),
      arrAt(trail.samples, s + 4),
      arrAt(trail.samples, s + 5),
    );
    _tmp.applyMatrix4(_invRoot);
    arr[i * 6 + 3] = _tmp.x;
    arr[i * 6 + 4] = _tmp.y;
    arr[i * 6 + 5] = _tmp.z;
  }
  for (let i = trail.count; i < SAMPLE_COUNT; i += 1) {
    const last = Math.max(0, trail.count - 1) * 6;
    for (let k = 0; k < 6; k += 1) arr[i * 6 + k] = arr[last + k] ?? 0;
  }
  attr.needsUpdate = true;
  trail.mesh.geometry.computeBoundingSphere();
}

/** Dense sample buffer; indices are written only within `count * 6`. */
function arrAt(buf: Float32Array, i: number): number {
  return buf[i] ?? 0;
}

export function stepStrikeTrail(
  trail: StrikeTrail,
  input: {
    combat: CombatState | undefined;
    renderMode: NeoRenderMode;
    root: Group;
    /** Knee (kick) or elbow (finisher). */
    proximal: Object3D;
    /** Foot joint (kick) or fist mesh (finisher). */
    distal: Object3D;
    /** Local-Y offset along proximal for the ribbon start (default 0 = joint origin). */
    proximalLocalY?: number;
    /** Local-Y offset along distal for the ribbon end (kick foot tip ≈ −0.42). */
    distalLocalY?: number;
    /** Gameplay/rig dt (may be 0 in hit-stop). */
    dt: number;
    /** Wall-clock dt for fade (R-12); defaults to `dt` when omitted. */
    realDt?: number;
  },
): void {
  const combat = input.combat;
  const phase = combat?.phase ?? 'none';
  if (trail.prevPhase !== 'windup' && phase === 'windup') trail.clear();
  trail.prevPhase = phase;

  const limb: 'arm' | 'leg' | null = combat?.action === 'kick' ? 'leg' : 'arm';
  if (trail.limb && limb && trail.limb !== limb) trail.clear();

  const emit = shouldEmit(combat);
  if (emit && combat) {
    trail.limb = limb;
    trail.fade = FADE_SEC;
    samplePoint(input.proximal, input.proximalLocalY ?? 0, _prox);
    samplePoint(input.distal, input.distalLocalY ?? 0, _dist);
    if (trail.count < SAMPLE_COUNT) {
      const s = trail.count * 6;
      trail.samples[s] = _prox.x;
      trail.samples[s + 1] = _prox.y;
      trail.samples[s + 2] = _prox.z;
      trail.samples[s + 3] = _dist.x;
      trail.samples[s + 4] = _dist.y;
      trail.samples[s + 5] = _dist.z;
      trail.count += 1;
    } else {
      trail.samples.copyWithin(0, 6);
      const s = (SAMPLE_COUNT - 1) * 6;
      trail.samples[s] = _prox.x;
      trail.samples[s + 1] = _prox.y;
      trail.samples[s + 2] = _prox.z;
      trail.samples[s + 3] = _dist.x;
      trail.samples[s + 4] = _dist.y;
      trail.samples[s + 5] = _dist.z;
    }
  } else if (trail.fade > 0) {
    const fadeDt = input.realDt ?? input.dt;
    trail.fade = Math.max(0, trail.fade - fadeDt);
  }

  const mat = trail.mesh.material as MeshBasicMaterial;
  if (trail.count >= 1 && trail.fade > 0 && input.renderMode === 'visible') {
    mat.opacity = 0.22 * Math.min(1, trail.fade / FADE_SEC);
    writeRibbon(trail, input.root);
    trail.mesh.visible = trail.count >= 2;
  } else {
    if (trail.fade <= 0) trail.count = 0;
    mat.opacity = 0;
    trail.mesh.visible = false;
  }
}
