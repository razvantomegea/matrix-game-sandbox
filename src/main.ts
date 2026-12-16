import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { createAtmosphere } from './atmosphere';
import { buildCity } from './city';
import { buildWorld } from './collision';
import { CAMERA, LOOP, PLAYER } from './config';
import { createFxSystem, playBassDrop } from './fx';
import { createHud, startDigitalRain } from './hud';
import { createInput } from './input';
import { createLoop } from './loop';
import {
  copyPlayerState,
  createPlayerState,
  flightBobOffset,
  type GameEvent,
  updatePlayer,
} from './player';
import { createTimeScale, tick, toggle } from './timescale';

const SUPERSONIC_VISUAL_SPEED = 80;
const COLLISION_CELL = 40;
const STATS_WINDOW = 120;

function hasWebGL2(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

function lerpAngle(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}

function main(): void {
  const startMessage = document.getElementById('start-message');
  const hud = createHud();
  startDigitalRain(document.getElementById('rain-canvas') as HTMLCanvasElement);

  if (!hasWebGL2()) {
    const jackIn = document.getElementById('jack-in');
    if (jackIn) {
      jackIn.hidden = true;
    }
    if (startMessage) {
      startMessage.textContent = 'WebGL2 is required';
    }
    return;
  }

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const camera = new PerspectiveCamera(
    CAMERA.fov,
    window.innerWidth / window.innerHeight,
    0.1,
    1200,
  );
  camera.rotation.order = 'YXZ';

  const city = buildCity();
  scene.add(city.group);
  const world = buildWorld(city.boxes, COLLISION_CELL);
  const atmosphere = createAtmosphere(scene);
  const fx = createFxSystem({
    scene,
    makeCanvas: (size) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      return c;
    },
  });

  const state = createPlayerState(new Vector3(0, 0, 0));
  const previous = createPlayerState();
  copyPlayerState(previous, state);
  const timeScale = createTimeScale();
  let audio: AudioContext | null = null;
  let paused = true;
  let elapsed = 0;

  const input = createInput({
    getMode: () => state.mode,
    isLocked: () => document.pointerLockElement === canvas,
    onToggleBulletTime: () => {
      if (toggle(timeScale) && timeScale.active && audio) {
        playBassDrop(audio);
      }
    },
    onToggleHelp: () => hud.toggleControls(),
  });
  input.attach(window, document);

  const emit = (e: GameEvent): void => fx.onEvent(e);
  const loop = createLoop(
    (dt) => {
      copyPlayerState(previous, state);
      updatePlayer(state, input.consumeIntent(), world, dt * timeScale.player, emit);
    },
    LOOP.fixedDt,
    LOOP.maxFrameSec,
  );

  document.getElementById('jack-in')?.addEventListener('click', () => {
    audio ??= new AudioContext();
    void audio.resume();
    void canvas.requestPointerLock();
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    paused = !locked;
    hud.showStartScreen(!locked);
    if (!locked) {
      input.resetHeld();
    }
  });
  document.addEventListener('pointerlockerror', () => {
    hud.showMessage('Pointer Lock was refused. Click JACK IN to try again.');
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  const frameTimes: number[] = [];
  const interpolatedPos = new Vector3();
  const eyePos = new Vector3();
  let lastMs = performance.now();

  function frame(nowMs: number): void {
    requestAnimationFrame(frame);
    const realDt = (nowMs - lastMs) / 1000;
    lastMs = nowMs;

    if (!paused) {
      tick(timeScale, realDt);
      loop.advance(realDt);
      elapsed += realDt;
    }

    const alpha = loop.alpha;
    interpolatedPos.lerpVectors(previous.pos, state.pos, alpha);
    const bob =
      state.mode === 'flying' ? flightBobOffset(elapsed, state.vel.length()) : 0;
    eyePos.set(
      interpolatedPos.x,
      interpolatedPos.y + PLAYER.eyeHeight + bob,
      interpolatedPos.z,
    );

    if (!paused) {
      const worldDt = realDt * timeScale.world;
      atmosphere.update(state.pos, worldDt);
      fx.update(worldDt, realDt, eyePos);
    }

    const shake = fx.getShakeOffset();
    camera.position.set(eyePos.x + shake.x, eyePos.y + shake.y, eyePos.z + shake.z);
    camera.rotation.set(
      lerpAngle(previous.pitch, state.pitch, alpha),
      lerpAngle(previous.yaw, state.yaw, alpha),
      lerpAngle(previous.roll, state.roll, alpha),
    );
    if (Math.abs(camera.fov - state.fov) > 0.01) {
      camera.fov = state.fov;
      camera.updateProjectionMatrix();
    }

    const slowFactor = (1 - timeScale.world) / (1 - 0.15);
    hud.setVignette(Math.max(0, Math.min(1, slowFactor)));
    hud.setFocus(timeScale.focus);
    hud.drawSpeedLines(
      state.mode === 'flying' && state.vel.length() > SUPERSONIC_VISUAL_SPEED
        ? Math.min(1, state.vel.length() / 220)
        : 0,
    );

    renderer.render(scene, camera);

    if (import.meta.env.DEV) {
      frameTimes.push(realDt);
      if (frameTimes.length > STATS_WINDOW) {
        frameTimes.shift();
      }
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] ?? realDt;
      hud.setStats(
        `${(1 / median).toFixed(0)} FPS (median) · ${city.buildingMeshCount} building meshes · ${renderer.info.render.calls} calls`,
      );
    }
  }

  hud.showStartScreen(true);
  requestAnimationFrame(frame);
}

main();
