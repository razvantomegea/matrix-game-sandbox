import {
  ACESFilmicToneMapping,
  MathUtils,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { createAtmosphere } from './atmosphere';
import { createBrowserCanvas } from './canvas';
import { buildCity } from './city';
import { buildWorld } from './collision';
import { CAMERA, FLIGHT, LOOP, PLAYER, TIME } from './config';
import { createFxSystem, playBassDrop } from './fx';
import { createHud, requireElement } from './hud';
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
const STATS_WINDOW_SEC = 60;
const STATS_REFRESH_SEC = 1;
const LOCK_REFUSED_MESSAGE = 'Pointer Lock was refused. Click JACK IN to try again.';

interface FrameSample {
  atSec: number;
  dt: number;
}

function hasWebGL2(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

function main(): void {
  const hud = createHud();
  const jackIn = requireElement('jack-in', HTMLButtonElement);
  hud.showStartScreen(true);

  if (!hasWebGL2()) {
    jackIn.hidden = true;
    hud.showMessage('WebGL2 is required');
    return;
  }

  const canvas = requireElement('game', HTMLCanvasElement);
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
  const fx = createFxSystem({ scene, makeCanvas: createBrowserCanvas });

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

  const frameSamples: FrameSample[] = [];
  let statsClockSec = 0;
  let statsRefreshAccSec = 0;

  function resetStats(): void {
    frameSamples.length = 0;
    statsClockSec = 0;
    statsRefreshAccSec = 0;
    hud.setStats('');
  }

  jackIn.addEventListener('click', () => {
    audio ??= new AudioContext();
    void audio.resume();
    Promise.resolve(canvas.requestPointerLock()).catch(() => {
      hud.showMessage(LOCK_REFUSED_MESSAGE);
    });
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    paused = !locked;
    hud.showStartScreen(!locked);
    if (locked) {
      hud.showMessage('');
      resetStats();
    } else {
      input.resetHeld();
    }
  });
  document.addEventListener('pointerlockerror', () => {
    hud.showMessage(LOCK_REFUSED_MESSAGE);
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  const interpolatedPos = new Vector3();
  const eyePos = new Vector3();
  let lastMs = performance.now();

  function frame(nowMs: number): void {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    const dt = Math.min(rawDt, LOOP.maxFrameSec);

    if (!paused) {
      tick(timeScale, dt);
      loop.advance(dt);
      elapsed += dt;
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
      const worldDt = dt * timeScale.world;
      atmosphere.update(state.pos, worldDt);
      fx.update(worldDt, dt, eyePos);
    }

    const shake = fx.getShakeOffset();
    camera.position.set(eyePos.x + shake.x, eyePos.y + shake.y, eyePos.z + shake.z);
    camera.rotation.set(
      MathUtils.lerp(previous.pitch, state.pitch, alpha),
      MathUtils.lerp(previous.yaw, state.yaw, alpha),
      MathUtils.lerp(previous.roll, state.roll, alpha),
    );
    if (Math.abs(camera.fov - state.fov) > 0.01) {
      camera.fov = state.fov;
      camera.updateProjectionMatrix();
    }

    const slowFactor = (1 - timeScale.world) / (1 - TIME.worldSlow);
    hud.setVignette(Math.max(0, Math.min(1, slowFactor)));
    hud.setFocus(timeScale.focus);
    hud.drawSpeedLines(
      state.mode === 'flying' && state.vel.length() > SUPERSONIC_VISUAL_SPEED
        ? Math.min(1, state.vel.length() / FLIGHT.superSpeed)
        : 0,
    );

    renderer.render(scene, camera);

    if (import.meta.env.DEV && !paused && rawDt > 0) {
      statsClockSec += rawDt;
      statsRefreshAccSec += rawDt;
      frameSamples.push({ atSec: statsClockSec, dt: rawDt });
      const cutoff = statsClockSec - STATS_WINDOW_SEC;
      while (frameSamples[0] && frameSamples[0].atSec < cutoff) {
        frameSamples.shift();
      }
      if (statsRefreshAccSec >= STATS_REFRESH_SEC) {
        statsRefreshAccSec = 0;
        const sorted = frameSamples.map((s) => s.dt).sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median =
          sorted.length % 2 === 1
            ? (sorted[mid] ?? rawDt)
            : ((sorted[mid - 1] ?? rawDt) + (sorted[mid] ?? rawDt)) / 2;
        hud.setStats(
          `${(1 / median).toFixed(0)} FPS (median) · ${city.buildingMeshCount} building meshes · ${renderer.info.render.calls} calls`,
        );
      }
    }
  }

  requestAnimationFrame(frame);
}

main();
