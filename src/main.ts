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
import { createSoundEngine, type SoundEngine } from './audio';
import { createBrowserCanvas } from './canvas';
import { buildCity } from './city';
import { buildWorld } from './collision';
import {
  applyHitToDummy,
  createCombatState,
  createDummyState,
  dummyAsTarget,
  evaluateIncomingHit,
  tickHitStop,
  triggerDummyBurst,
  updateCombat,
  updateDummy,
} from './combat';
import { CAMERA, FLIGHT, LOOP, PLAYER, TIME } from './config';
import { createFxSystem } from './fx';
import { type CrosshairState, createHud, requireElement } from './hud';
import { createInput } from './input';
import { createLoop } from './loop';
import {
  copyPlayerState,
  createPlayerState,
  flightBobOffset,
  type GameEvent,
  updatePlayer,
} from './player';
import { createProjectileFx } from './projectile-fx';
import {
  canStopBullets,
  createProjectileSystem,
  frozenProjectileCount,
  spawnProjectile,
  updateProjectiles,
} from './projectiles';
import { createFirstPersonRig } from './rig';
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
  renderer.autoClear = false;
  renderer.info.autoReset = false;

  const aspect = window.innerWidth / window.innerHeight;
  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA.fov, aspect, 0.1, 1200);
  camera.rotation.order = 'YXZ';

  const city = buildCity();
  scene.add(city.group);
  const world = buildWorld(city.boxes, COLLISION_CELL);
  const atmosphere = createAtmosphere(scene);
  const fx = createFxSystem({ scene, makeCanvas: createBrowserCanvas });
  const projectileFx = createProjectileFx(scene);
  const rig = createFirstPersonRig(aspect);

  const state = createPlayerState(new Vector3(0, 0, 0));
  const previous = createPlayerState();
  copyPlayerState(previous, state);
  const combat = createCombatState();
  const dummy = createDummyState();
  const projectiles = createProjectileSystem();
  const timeScale = createTimeScale();

  let sound: SoundEngine | null = null;
  let paused = true;
  let elapsed = 0;
  let hitFlashSec = 0;
  let isStoppingBullets = false;

  const input = createInput({
    getMode: () => state.mode,
    isLocked: () => document.pointerLockElement === canvas,
    onToggleBulletTime: () => {
      if (toggle(timeScale)) {
        sound?.setBulletTime(timeScale.active);
      }
    },
    onToggleHelp: () => hud.toggleControls(),
  });
  input.attach(window, document);

  const playerForward = new Vector3(0, 0, -1);
  const aimDir = new Vector3();

  const emit = (e: GameEvent): void => {
    fx.onEvent(e);
    sound?.onGameEvent(e);
  };

  const loop = createLoop(
    (stepDt) => {
      if (combat.hitStopTimer > 0) {
        return;
      }

      copyPlayerState(previous, state);
      const playerDt = stepDt * timeScale.player;
      const worldDt = stepDt * timeScale.world;
      const combatInput = input.consumeCombatInput();

      if (combatInput.fireDummy) {
        triggerDummyBurst(dummy);
      }

      updatePlayer(state, input.consumeIntent(), world, playerDt, emit);

      const cosPitch = Math.cos(state.pitch);
      playerForward.set(
        -Math.sin(state.yaw) * cosPitch,
        Math.sin(state.pitch),
        -Math.cos(state.yaw) * cosPitch,
      );

      updateCombat(combat, combatInput, playerDt, {
        playerPos: state.pos,
        yaw: state.yaw,
        pitch: state.pitch,
        targets: [dummyAsTarget(dummy)],
        onSwing: (kind, comboStep) => {
          sound?.playWhoosh(kind, comboStep);
          fx.addCameraPunch(playerForward.clone().multiplyScalar(0.022));
        },
        onHit: (hit) => {
          applyHitToDummy(dummy, hit);
          sound?.playImpact(hit.attack, hit.counter);
          fx.spawnSparks(hit.hitPos, 'impact');
          const punchMag =
            hit.attack === 'kick' ? 0.11 : hit.attack === 'finisher' ? 0.085 : 0.05;
          fx.addCameraPunch(playerForward.clone().multiplyScalar(punchMag));
          hitFlashSec = 0.14;
        },
      });

      updateDummy(
        dummy,
        worldDt,
        (muzzleOrigin) => {
          aimDir
            .set(
              state.pos.x - muzzleOrigin.x,
              state.pos.y + PLAYER.eyeHeight * 0.82 - muzzleOrigin.y,
              state.pos.z - muzzleOrigin.z,
            )
            .normalize();
          spawnProjectile(projectiles, muzzleOrigin, aimDir);
          sound?.playGunshot();
          fx.spawnSparks(muzzleOrigin, 'impact');
        },
        world,
      );

      isStoppingBullets = canStopBullets(combatInput.stopBullets, timeScale.active);
      const slowFactor = Math.max(
        0,
        Math.min(1, (1 - timeScale.world) / (1 - TIME.worldSlow)),
      );

      updateProjectiles(projectiles, {
        worldDt,
        realDt: stepDt,
        world,
        playerPos: state.pos,
        playerForward,
        freezeActive: isStoppingBullets,
        onRipple: (pos, dir) => {
          projectileFx.spawnRipple(pos, dir, slowFactor);
        },
        onPlayerHit: (incoming, hitPos) => {
          const res = evaluateIncomingHit(combat, incoming, playerForward);
          if (res.outcome === 'parried') {
            sound?.playParry();
            fx.spawnSparks(hitPos, 'parry');
            fx.addCameraPunch(playerForward.clone().multiplyScalar(0.12));
          } else if (res.outcome === 'blocked') {
            sound?.playImpact('body', false);
            fx.spawnSparks(hitPos, 'impact');
            fx.addCameraPunch(incoming.dir.clone().multiplyScalar(0.045));
          } else {
            sound?.playImpact('body', false);
            fx.addCameraPunch(incoming.dir.clone().multiplyScalar(0.085));
          }
        },
        onWorldImpact: (impactPos) => {
          fx.spawnSparks(impactPos, 'impact');
        },
        onWhiz: () => {
          sound?.playWhiz();
        },
        onDropFrozen: () => {
          sound?.playBulletDrop();
        },
      });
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
    sound ??= createSoundEngine(new AudioContext());
    void sound.resume();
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
      isStoppingBullets = false;
      sound?.setFlightWind(0, false, true);
      sound?.setFreezeHum(false, 0, true);
    }
  });
  document.addEventListener('pointerlockerror', () => {
    hud.showMessage(LOCK_REFUSED_MESSAGE);
  });

  window.addEventListener('resize', () => {
    const nextAspect = window.innerWidth / window.innerHeight;
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = nextAspect;
    camera.updateProjectionMatrix();
    rig.resize(nextAspect);
  });

  const interpolatedPos = new Vector3();
  const eyePos = new Vector3();
  let lastMs = performance.now();

  function frame(nowMs: number): void {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    const dt = Math.min(rawDt, LOOP.maxFrameSec);

    let hitStopped = false;
    if (!paused) {
      if (combat.hitStopTimer > 0) {
        const buffered = input.consumeCombatInput();
        if (buffered.fireDummy) {
          triggerDummyBurst(dummy);
        }
        hitStopped = tickHitStop(combat, dt, buffered);
      }

      if (!hitStopped) {
        tick(timeScale, dt);
        sound?.setBulletTime(timeScale.active);
        loop.advance(dt);
        elapsed += dt;
      }

      if (hitFlashSec > 0) {
        hitFlashSec = Math.max(0, hitFlashSec - dt);
      }
    }

    const alpha = loop.alpha;
    interpolatedPos.lerpVectors(previous.pos, state.pos, alpha);
    const speed = state.vel.length();
    const bob = state.mode === 'flying' ? flightBobOffset(elapsed, speed) : 0;
    eyePos.set(
      interpolatedPos.x,
      interpolatedPos.y + PLAYER.eyeHeight + bob,
      interpolatedPos.z,
    );

    if (!paused) {
      const worldDt = hitStopped ? 0 : dt * timeScale.world;
      const rigDt = hitStopped ? 0 : dt * timeScale.player;
      if (!hitStopped) {
        atmosphere.update(state.pos, worldDt);
        projectileFx.sync(projectiles, worldDt);
        projectileFx.updateDummy(dummy);
        rig.update(rigDt, {
          combat,
          mode: state.mode,
          speed,
          wallSide: state.wallSide,
          stoppingBullets: isStoppingBullets,
        });
      }
      fx.update(worldDt, dt, eyePos);
      sound?.setFlightWind(speed, state.mode === 'flying', paused);
      sound?.setFreezeHum(isStoppingBullets, frozenProjectileCount(projectiles), paused);
    }

    const shake = fx.getShakeOffset();
    const punch = fx.getPunchOffset();
    camera.position.set(
      eyePos.x + shake.x + punch.x,
      eyePos.y + shake.y + punch.y,
      eyePos.z + shake.z + punch.z,
    );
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
    hud.setHealth(combat.health);

    const crosshairState: CrosshairState =
      combat.parryFlashTimer > 0
        ? 'parry'
        : hitFlashSec > 0
          ? 'hit'
          : isStoppingBullets
            ? 'palm'
            : combat.guarding
              ? 'guard'
              : 'idle';
    hud.setCrosshairState(crosshairState);

    hud.drawSpeedLines(
      state.mode === 'flying' && speed > SUPERSONIC_VISUAL_SPEED
        ? Math.min(1, speed / FLIGHT.superSpeed)
        : 0,
    );

    renderer.info.reset();
    renderer.clear();
    renderer.render(scene, camera);
    rig.render(renderer);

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
