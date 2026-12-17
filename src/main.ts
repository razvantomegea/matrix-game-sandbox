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
import { computeCameraFrame, createCameraRigState, toggleCameraMode } from './camera';
import { createBrowserCanvas } from './canvas';
import { loadCharacterAssets } from './characters/asset-loader';
import {
  createCivilianCrowdRenderer,
  createCivilianSystem,
  notifyCivilianHazard,
  updateCivilians,
} from './characters/civilians';
import { createHumanoidActor } from './characters/human-rig';
import { createCharacterMaterialLibrary } from './characters/materials';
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
import { CAMERA, CITY, FLIGHT, LOOP, PLAYER, TIME } from './config';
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
import { createPostProcessor } from './postprocessing';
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
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = false;
  renderer.info.autoReset = false;

  const aspect = window.innerWidth / window.innerHeight;
  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA.fov, aspect, 0.1, 1200);
  camera.rotation.order = 'YXZ';

  const city = buildCity();
  scene.add(city.group);
  const world = buildWorld(city.boxes, COLLISION_CELL);
  const atmosphere = createAtmosphere(scene, renderer);
  const fx = createFxSystem({ scene, makeCanvas: createBrowserCanvas });
  const projectileFx = createProjectileFx(scene);
  const rig = createFirstPersonRig(aspect);

  const materialLib = createCharacterMaterialLibrary(CITY.seed ^ 0x9e37);
  let neoActor = createHumanoidActor({
    materials: materialLib.neo,
    hasCoatTails: true,
    hasSunglasses: true,
    envMap: atmosphere.getEnvironmentTexture(),
    envIntensity: atmosphere.getEnvironmentIntensity(),
  });
  scene.add(neoActor.root);
  const civilians = createCivilianSystem(world, CITY.seed ^ 0x4c1b);
  const civilianCrowd = createCivilianCrowdRenderer(civilians, materialLib);
  scene.add(civilianCrowd.group);

  const cameraRig = createCameraRigState();
  const postProcessor = createPostProcessor({
    renderer,
    scene,
    camera,
    rig,
    getExcludedFromGtao: () =>
      neoActor.renderMode === 'shadow-only'
        ? [atmosphere.sky, neoActor.root]
        : [atmosphere.sky],
  });

  function syncEnvironment(): void {
    const envMap = atmosphere.getEnvironmentTexture();
    const envIntensity = atmosphere.getEnvironmentIntensity();
    city.setEnvironmentState({
      dayBlend: atmosphere.state.dayBlend,
      wetness: atmosphere.state.wetness,
      envMap,
      envIntensity,
    });
    materialLib.setEnvironment(envMap, envIntensity);
    postProcessor.setDayBlend(atmosphere.state.dayBlend);
  }
  syncEnvironment();

  loadCharacterAssets()
    .then((pack) => {
      for (const err of pack.errors) {
        console.warn(`[characters] Failed to load ${err.role} model: ${err.message}`);
      }
      const envMap = atmosphere.getEnvironmentTexture();
      const envIntensity = atmosphere.getEnvironmentIntensity();
      if (pack.models.neo) {
        const renderMode = neoActor.renderMode;
        scene.remove(neoActor.root);
        neoActor = createHumanoidActor({
          materials: materialLib.neo,
          hasCoatTails: true,
          hasSunglasses: true,
          loadedAsset: pack.models.neo,
          envMap,
          envIntensity,
        });
        neoActor.setRenderMode(renderMode);
        scene.add(neoActor.root);
      }
      if (pack.models.civilian) {
        civilianCrowd.applyLoadedAsset(pack.models.civilian, envMap, envIntensity);
      }
    })
    .catch((err: unknown) => {
      console.warn('[characters] Asset loader failed; using procedural rig', err);
    });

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
  let lastMove = { x: 0, z: 0 };

  const input = createInput({
    getMode: () => state.mode,
    isLocked: () => document.pointerLockElement === canvas,
    onToggleBulletTime: () => {
      if (toggle(timeScale)) {
        sound?.setBulletTime(timeScale.active);
      }
    },
    onToggleHelp: () => hud.toggleControls(),
    onToggleCamera: () => {
      toggleCameraMode(cameraRig);
    },
    onToggleDayNight: () => {
      atmosphere.toggleDayNight();
    },
    onToggleRain: () => {
      atmosphere.toggleRain();
    },
    onToggleColorGrade: () => {
      postProcessor.toggleColorGrade();
    },
  });
  input.attach(window, document);

  const playerForward = new Vector3(0, 0, -1);
  const aimDir = new Vector3();

  const emit = (e: GameEvent): void => {
    fx.onEvent(e);
    sound?.onGameEvent(e);
    if (e.type === 'launch' || e.type === 'impact' || e.type === 'boom') {
      notifyCivilianHazard(civilians, e.type, e.pos);
    }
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

      const intent = input.consumeIntent();
      lastMove = intent.move;
      updatePlayer(state, intent, world, playerDt, emit);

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
          notifyCivilianHazard(civilians, 'combat', state.pos);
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
          notifyCivilianHazard(civilians, 'gunfire', muzzleOrigin);
          fx.spawnSparks(muzzleOrigin, 'impact');
        },
        world,
      );

      updateCivilians(civilians, world, state.pos, worldDt);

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
    postProcessor.resize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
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

    const worldDt = paused || hitStopped ? 0 : dt * timeScale.world;
    const rigDt = paused || hitStopped ? 0 : dt * timeScale.player;
    atmosphere.update(state.pos, worldDt, paused || hitStopped ? 0 : dt);
    syncEnvironment();

    if (!paused) {
      if (!hitStopped) {
        projectileFx.sync(projectiles, worldDt);
        projectileFx.updateDummy(dummy);
      }
      fx.update(worldDt, dt, eyePos);
      sound?.setFlightWind(speed, state.mode === 'flying', paused);
      sound?.setFreezeHum(isStoppingBullets, frozenProjectileCount(projectiles), paused);
    }

    const viewPitch = MathUtils.lerp(previous.pitch, state.pitch, alpha);
    const viewYaw = MathUtils.lerp(previous.yaw, state.yaw, alpha);
    const viewRoll = MathUtils.lerp(previous.roll, state.roll, alpha);

    neoActor.update(rigDt, {
      pos: interpolatedPos,
      yaw: viewYaw,
      pitch: viewPitch,
      roll: viewRoll,
      horizontalSpeed: Math.hypot(state.vel.x, state.vel.z),
      verticalVel: state.vel.y,
      forwardMove: lastMove.z,
      strafeMove: lastMove.x,
      mode: state.mode,
      wallSide: state.wallSide,
      combat,
      bulletTimeActive: timeScale.active,
      stoppingBullets: isStoppingBullets,
    });
    civilianCrowd.sync(civilians, worldDt);

    const camFrame = computeCameraFrame(
      cameraRig,
      {
        interpolatedPos,
        eyePos,
        yaw: viewYaw,
        pitch: viewPitch,
        roll: viewRoll,
        baseFov: state.fov,
        mode: state.mode,
        speed,
        shakeOffset: fx.getShakeOffset(),
        punchOffset: fx.getPunchOffset(),
      },
      world,
      paused ? 0 : dt,
    );
    camera.position.copy(camFrame.position);
    camera.rotation.set(camFrame.pitch, camFrame.yaw, camFrame.roll);
    if (Math.abs(camera.fov - camFrame.fov) > 0.01) {
      camera.fov = camFrame.fov;
      camera.updateProjectionMatrix();
    }
    if (neoActor.renderMode !== camFrame.neoRenderMode) {
      neoActor.setRenderMode(camFrame.neoRenderMode);
    }
    postProcessor.setOverlayEnabled(camFrame.showFirstPersonRig);

    if (!paused && !hitStopped && camFrame.showFirstPersonRig) {
      rig.update(rigDt, {
        combat,
        mode: state.mode,
        speed,
        wallSide: state.wallSide,
        stoppingBullets: isStoppingBullets,
      });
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

    renderer.shadowMap.needsUpdate = true;
    renderer.info.reset();
    postProcessor.render(dt);

    if (!paused && rawDt > 0) {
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
        const medianFps = 1 / median;
        atmosphere.setRainScale(
          postProcessor.reportMedianFps(medianFps, statsClockSec, frameSamples.length),
        );
        if (import.meta.env.DEV) {
          hud.setStats(
            `${medianFps.toFixed(0)} FPS (median) · ${city.buildingMeshCount} building meshes · ${renderer.info.render.calls} calls`,
          );
        }
      }
    }
  }

  requestAnimationFrame(frame);
}

main();
