import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  type Scene,
  TorusGeometry,
  Vector3,
} from 'three';
import {
  type CanvasFactory,
  type CanvasLike,
  createBrowserCanvas,
  get2dContext,
} from './canvas';
import { FX } from './config';
import type { GameEvent } from './player';

const RING_SECONDS = 0.6;
const RING_OPACITY = 0.9;
const SHAKE_DECAY_PER_SEC = 2.5;
const DUST_COUNT = 60;
const DUST_SECONDS = 1.0;
const DUST_OPACITY = 0.8;
const DUST_END_SCALE = 13;
const BOOM_SECONDS = 0.8;
const BOOM_OPACITY = 0.6;
const BOOM_START_SCALE = 2;
const BOOM_END_SCALE = 8;
const BOOM_BASE_AHEAD = 2;
const SPARK_COUNT = 32;
const SPARK_SECONDS = 0.28;
const PUNCH_DECAY_LAMBDA = 16;
const CONE_AXIS = new Vector3(0, 1, 0);

interface TimedEffect {
  object: Mesh | Points;
  material: MeshBasicMaterial | PointsMaterial;
  opacity: number;
  fromScale: number;
  toScale: number;
  age: number;
  duration: number;
  coneDir?: Vector3;
}

interface DecalEntry {
  mesh: Mesh;
  material: MeshBasicMaterial;
}

export type SparkKind = 'parry' | 'impact';

export interface FxSystem {
  onEvent(e: GameEvent): void;
  spawnSparks(pos: Vector3, kind: SparkKind): void;
  addCameraPunch(offset: Vector3): void;
  update(worldDt: number, realDt: number, eyePos: Vector3): void;
  getShakeOffset(): Vector3;
  getPunchOffset(): Vector3;
}

export interface FxOptions {
  scene: Scene;
  makeCanvas?: CanvasFactory;
}

function createCraterTexture(makeCanvas: CanvasFactory): CanvasTexture<CanvasLike> {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = get2dContext(canvas);
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    8,
    size / 2,
    size / 2,
    size / 2,
  );
  gradient.addColorStop(0, 'rgba(0,0,0,0.9)');
  gradient.addColorStop(0.6, 'rgba(10,30,18,0.6)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}

function createDustGeometry(): BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i < DUST_COUNT; i += 1) {
    const angle = (i / DUST_COUNT) * Math.PI * 2;
    positions.push(Math.cos(angle) * 0.3, 0, Math.sin(angle) * 0.3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

function createSparkGeometry(): BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / SPARK_COUNT);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 0.18 + (i % 3) * 0.09;
    positions.push(
      Math.sin(phi) * Math.cos(theta) * r,
      Math.cos(phi) * r,
      Math.sin(phi) * Math.sin(theta) * r,
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

export function createFxSystem(options: FxOptions): FxSystem {
  const { scene, makeCanvas = createBrowserCanvas } = options;
  const timed: TimedEffect[] = [];
  const decals: DecalEntry[] = [];
  let shakeAmplitude = 0;
  const punchOffset = new Vector3();

  const craterTexture = createCraterTexture(makeCanvas);
  const decalGeometry = new PlaneGeometry(1, 1);
  decalGeometry.rotateX(-Math.PI / 2);
  const ringGeometry = new TorusGeometry(1, 0.08, 8, 48);
  ringGeometry.rotateX(Math.PI / 2);
  const coneGeometry = new ConeGeometry(1, 2, 24, 1, true);
  const dustGeometry = createDustGeometry();
  const sparkGeometry = createSparkGeometry();

  function spawnRing(pos: Vector3, scale: number): void {
    const material = new MeshBasicMaterial({
      color: 0x7dffc0,
      transparent: true,
      opacity: RING_OPACITY,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(ringGeometry, material);
    mesh.position.copy(pos);
    scene.add(mesh);
    timed.push({
      object: mesh,
      material,
      opacity: RING_OPACITY,
      fromScale: 0,
      toScale: scale,
      age: 0,
      duration: RING_SECONDS,
    });
  }

  function spawnDust(pos: Vector3): void {
    const material = new PointsMaterial({
      color: 0x9fffd0,
      size: 0.35,
      transparent: true,
      opacity: DUST_OPACITY,
    });
    const points = new Points(dustGeometry, material);
    points.position.copy(pos);
    scene.add(points);
    timed.push({
      object: points,
      material,
      opacity: DUST_OPACITY,
      fromScale: 1,
      toScale: DUST_END_SCALE,
      age: 0,
      duration: DUST_SECONDS,
    });
  }

  function spawnBoomCone(pos: Vector3, dir: Vector3): void {
    const unitDir = dir.clone().normalize();
    const material = new MeshBasicMaterial({
      color: 0xc7ffe0,
      transparent: true,
      opacity: BOOM_OPACITY,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(coneGeometry, material);
    mesh.quaternion.setFromUnitVectors(CONE_AXIS, unitDir);
    mesh.scale.setScalar(BOOM_START_SCALE);
    mesh.position.copy(pos).addScaledVector(unitDir, BOOM_START_SCALE + BOOM_BASE_AHEAD);
    scene.add(mesh);
    timed.push({
      object: mesh,
      material,
      opacity: BOOM_OPACITY,
      fromScale: BOOM_START_SCALE,
      toScale: BOOM_END_SCALE,
      age: 0,
      duration: BOOM_SECONDS,
      coneDir: unitDir,
    });
  }

  function spawnDecal(pos: Vector3, strength: number): void {
    const material = new MeshBasicMaterial({
      map: craterTexture,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new Mesh(decalGeometry, material);
    mesh.position.set(pos.x, pos.y + 0.03, pos.z);
    mesh.scale.setScalar(6 + strength * 4);
    scene.add(mesh);
    decals.push({ mesh, material });
    while (decals.length > FX.maxDecals) {
      const oldest = decals.shift();
      if (oldest) {
        scene.remove(oldest.mesh);
        oldest.material.dispose();
      }
    }
  }

  function spawnSparks(pos: Vector3, kind: SparkKind): void {
    const isParry = kind === 'parry';
    const material = new PointsMaterial({
      color: isParry ? 0xd9ff7a : 0x8dffbe,
      size: isParry ? 0.11 : 0.075,
      transparent: true,
      opacity: 1,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const points = new Points(sparkGeometry, material);
    points.position.copy(pos);
    scene.add(points);
    timed.push({
      object: points,
      material,
      opacity: 1,
      fromScale: 0.3,
      toScale: isParry ? 3.4 : 2.1,
      age: 0,
      duration: SPARK_SECONDS,
    });
  }

  function addCameraPunch(offset: Vector3): void {
    punchOffset.add(offset);
  }

  function onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'launch':
        spawnRing(e.pos, 6);
        spawnDust(e.pos);
        shakeAmplitude = Math.max(shakeAmplitude, FX.launchShake * e.strength);
        break;
      case 'boom':
        spawnBoomCone(e.pos, e.dir);
        shakeAmplitude = Math.max(shakeAmplitude, FX.boomShake);
        break;
      case 'impact':
        spawnDecal(e.pos, e.strength);
        spawnRing(e.pos, 14 * e.strength);
        spawnDust(e.pos);
        shakeAmplitude = Math.max(shakeAmplitude, FX.impactShake * e.strength);
        break;
      case 'land':
        shakeAmplitude = Math.max(shakeAmplitude, FX.landShake * e.strength);
        break;
      default: {
        const exhaustive: never = e;
        throw new Error(`Unhandled event: ${String(exhaustive)}`);
      }
    }
  }

  function update(worldDt: number, realDt: number, eyePos: Vector3): void {
    for (let i = timed.length - 1; i >= 0; i -= 1) {
      const item = timed[i];
      if (!item) continue;
      item.age += worldDt;
      const t = Math.min(1, item.age / item.duration);
      const scale = Math.max(0.01, item.fromScale + (item.toScale - item.fromScale) * t);
      item.object.scale.setScalar(scale);
      if (item.coneDir) {
        item.object.position
          .copy(eyePos)
          .addScaledVector(item.coneDir, scale + BOOM_BASE_AHEAD);
      }
      item.material.opacity = item.opacity * (1 - t);
      if (t >= 1) {
        scene.remove(item.object);
        item.material.dispose();
        timed.splice(i, 1);
      }
    }
    shakeAmplitude = Math.max(
      0,
      shakeAmplitude - SHAKE_DECAY_PER_SEC * realDt * shakeAmplitude - 0.0001,
    );
    punchOffset.x = MathUtils.damp(punchOffset.x, 0, PUNCH_DECAY_LAMBDA, realDt);
    punchOffset.y = MathUtils.damp(punchOffset.y, 0, PUNCH_DECAY_LAMBDA, realDt);
    punchOffset.z = MathUtils.damp(punchOffset.z, 0, PUNCH_DECAY_LAMBDA, realDt);
  }

  function getShakeOffset(): Vector3 {
    return new Vector3(
      (Math.random() - 0.5) * shakeAmplitude,
      (Math.random() - 0.5) * shakeAmplitude,
      (Math.random() - 0.5) * shakeAmplitude,
    );
  }

  function getPunchOffset(): Vector3 {
    return punchOffset.clone();
  }

  return {
    onEvent,
    spawnSparks,
    addCameraPunch,
    update,
    getShakeOffset,
    getPunchOffset,
  };
}

const BASS_DROP_SECONDS = 1.2;

export function playBassDrop(audio: AudioContext): void {
  const now = audio.currentTime;
  const end = now + BASS_DROP_SECONDS;

  const oscillator = audio.createOscillator();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(55, now);
  oscillator.frequency.exponentialRampToValueAtTime(30, end);

  const oscillatorGain = audio.createGain();
  oscillatorGain.gain.setValueAtTime(0.8, now);
  oscillatorGain.gain.exponentialRampToValueAtTime(0.001, end);
  oscillator.connect(oscillatorGain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(end);

  const noiseBuffer = audio.createBuffer(
    1,
    Math.floor(audio.sampleRate * BASS_DROP_SECONDS),
    audio.sampleRate,
  );
  const samples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = Math.random() * 2 - 1;
  }
  const noise = audio.createBufferSource();
  noise.buffer = noiseBuffer;
  const lowpass = audio.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(200, now);
  lowpass.frequency.exponentialRampToValueAtTime(40, end);
  const noiseGain = audio.createGain();
  noiseGain.gain.setValueAtTime(0.3, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, end);
  noise.connect(lowpass).connect(noiseGain).connect(audio.destination);
  noise.start(now);
}
