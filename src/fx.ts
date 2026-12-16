import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  type Scene,
  TorusGeometry,
  Vector3,
} from 'three';
import type { CanvasFactory, CanvasLike } from './city';
import { FX } from './config';
import type { GameEvent } from './player';

const RING_SECONDS = 0.6;
const SHAKE_DECAY_PER_SEC = 2.5;
const DUST_COUNT = 60;
const DUST_SECONDS = 1.0;
const BOOM_SECONDS = 0.8;
const BOOM_START_SCALE = 2;
const BOOM_END_SCALE = 8;
const BOOM_BASE_AHEAD = 2;
const CONE_AXIS = new Vector3(0, 1, 0);
const IMPACT_SHAKE = 0.9;
const LAND_SHAKE = 0.15;

interface Timed {
  mesh: Mesh | Points;
  age: number;
  duration: number;
  coneDir?: Vector3;
}

export interface FxSystem {
  onEvent(e: GameEvent): void;
  update(worldDt: number, realDt: number, eyePos: Vector3): void;
  getShakeOffset(): Vector3;
  getDecalCount(): number;
}

export interface FxOptions {
  scene: Scene;
  makeCanvas: CanvasFactory;
}

function createCraterTexture(makeCanvas: CanvasFactory): CanvasTexture<CanvasLike> {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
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
  }
  return new CanvasTexture(canvas);
}

export function createFxSystem(options: FxOptions): FxSystem {
  const { scene } = options;
  const timed: Timed[] = [];
  const decals: Mesh[] = [];
  let shakeAmplitude = 0;

  const craterTexture = createCraterTexture(options.makeCanvas);
  const decalGeometry = new PlaneGeometry(1, 1);
  decalGeometry.rotateX(-Math.PI / 2);
  const ringGeometry = new TorusGeometry(1, 0.08, 8, 48);
  ringGeometry.rotateX(Math.PI / 2);
  const coneGeometry = new ConeGeometry(1, 2, 24, 1, true);

  function spawnRing(pos: Vector3, scale: number): void {
    const material = new MeshBasicMaterial({
      color: 0x7dffc0,
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(ringGeometry, material);
    mesh.position.copy(pos);
    mesh.userData.scale = scale;
    scene.add(mesh);
    timed.push({ mesh, age: 0, duration: RING_SECONDS });
  }

  function spawnDust(pos: Vector3): void {
    const positions: number[] = [];
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const angle = (i / DUST_COUNT) * Math.PI * 2;
      positions.push(Math.cos(angle) * 0.3, 0, Math.sin(angle) * 0.3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    const material = new PointsMaterial({
      color: 0x9fffd0,
      size: 0.35,
      transparent: true,
      opacity: 0.8,
    });
    const points = new Points(geometry, material);
    points.position.copy(pos);
    scene.add(points);
    timed.push({ mesh: points, age: 0, duration: DUST_SECONDS });
  }

  function spawnBoomCone(pos: Vector3, dir: Vector3): void {
    const unitDir = dir.clone().normalize();
    const material = new MeshBasicMaterial({
      color: 0xc7ffe0,
      transparent: true,
      opacity: 0.6,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(coneGeometry, material);
    mesh.quaternion.setFromUnitVectors(CONE_AXIS, unitDir);
    mesh.scale.setScalar(BOOM_START_SCALE);
    mesh.position.copy(pos).addScaledVector(unitDir, BOOM_START_SCALE + BOOM_BASE_AHEAD);
    scene.add(mesh);
    timed.push({ mesh, age: 0, duration: BOOM_SECONDS, coneDir: unitDir });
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
    decals.push(mesh);
    while (decals.length > FX.maxDecals) {
      const oldest = decals.shift();
      if (oldest) {
        scene.remove(oldest);
        (oldest.material as MeshBasicMaterial).dispose();
      }
    }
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
        shakeAmplitude = Math.max(shakeAmplitude, FX.launchShake * 0.5);
        break;
      case 'impact':
        spawnDecal(e.pos, e.strength);
        spawnRing(e.pos, 14 * e.strength);
        spawnDust(e.pos);
        shakeAmplitude = Math.max(shakeAmplitude, IMPACT_SHAKE * e.strength);
        break;
      case 'land':
        shakeAmplitude = Math.max(shakeAmplitude, LAND_SHAKE * e.strength);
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
      if (item.coneDir) {
        const s = BOOM_START_SCALE + (BOOM_END_SCALE - BOOM_START_SCALE) * t;
        item.mesh.scale.setScalar(s);
        item.mesh.position
          .copy(eyePos)
          .addScaledVector(item.coneDir, s + BOOM_BASE_AHEAD);
      } else if (item.mesh instanceof Mesh) {
        const baseScale = (item.mesh.userData.scale as number | undefined) ?? 1;
        item.mesh.scale.setScalar(Math.max(0.01, baseScale * t));
      } else {
        item.mesh.scale.setScalar(1 + t * 12);
      }
      const material = item.mesh.material as MeshBasicMaterial | PointsMaterial;
      material.opacity = 0.9 * (1 - t);
      if (t >= 1) {
        scene.remove(item.mesh);
        material.dispose();
        timed.splice(i, 1);
      }
    }
    shakeAmplitude = Math.max(
      0,
      shakeAmplitude - SHAKE_DECAY_PER_SEC * realDt * shakeAmplitude - 0.0001,
    );
  }

  function getShakeOffset(): Vector3 {
    return new Vector3(
      (Math.random() - 0.5) * shakeAmplitude,
      (Math.random() - 0.5) * shakeAmplitude,
      (Math.random() - 0.5) * shakeAmplitude,
    );
  }

  return {
    onEvent,
    update,
    getShakeOffset,
    getDecalCount: () => decals.length,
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
