import {
  Color,
  MathUtils,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three';
import { createAgentRenderer } from './agents/agent-render';
import {
  activeAgentCount,
  agentTargets,
  threatAngle,
  triggerDebugBurst,
} from './agents/agent-system';
import { createFlankArcs } from './agents/threat-arcs';
import { createAtmosphere } from './atmosphere';
import { createSoundEngine, type SoundEngine } from './audio';
import { computeCameraFrame, createCameraRigState, toggleCameraMode } from './camera';
import { createBrowserCanvas } from './canvas';
import { loadCharacterAssets } from './characters/asset-loader';
import { createCivilianCrowdRenderer } from './characters/civilians';
import { createCharacterMaterialLibrary } from './characters/materials';
import { createNeoView } from './characters/neo-view';
import { buildCity } from './city';
import {
  createCodeVisionState,
  stepCodeVisionState,
  toggleCodeVisionState,
} from './code-vision';
import { buildWorld } from './collision';
import { tickHitStop } from './combat';
import { CAMERA, CITY, DEATH, FLIGHT, LOOP, PLAYER, STUNT, TIME } from './config';
import { createFeedbackSinks } from './feedback';
import { createFrameStats } from './frame-stats';
import { createFxSystem } from './fx';
import { createGameRenderer } from './game-renderer';
import { createHud, crosshairStateFor, requireElement } from './hud';
import { type CombatInput, createInput } from './input';
import { createLoop } from './loop';
import { flightBobOffset } from './player';
import { createPostProcessor } from './postprocessing';
import { createProjectileFx } from './projectile-fx';
import { frozenProjectileCount } from './projectiles';
import { createFirstPersonRig } from './rig';
import {
  createSimulation,
  dyingProgress,
  resetSimulation,
  stepSimulation,
  toggleGunsEnabled,
} from './simulation';
import { stuntEyeDrop } from './stunts';
import { tick, toggle } from './timescale';

const SUPERSONIC_VISUAL_SPEED = 80;
const COLLISION_CELL = 40;
const NEO_FIRST_PERSON_COLOR = new Color(0x0b0f0d);
const LOCK_REFUSED_MESSAGE = 'Pointer Lock was refused. Click JACK IN to try again.';

function hasWebGL2(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

function main(): void {
  const hud = createHud();
  const jackIn = requireElement('jack-in', HTMLButtonElement);
  const reEnter = requireElement('re-enter', HTMLButtonElement);
  hud.showStartScreen(true);

  if (!hasWebGL2()) {
    jackIn.hidden = true;
    hud.showMessage('WebGL2 is required');
    return;
  }

  const canvas = requireElement('game', HTMLCanvasElement);
  const renderer = createGameRenderer(canvas);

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

  const sim = createSimulation(world, CITY.seed);
  const { player: state, previous, combat, timeScale } = sim;
  const codeVision = createCodeVisionState();

  const materialLib = createCharacterMaterialLibrary(CITY.seed ^ 0x9e37);
  const neoView = createNeoView(
    materialLib.neo,
    atmosphere.getEnvironmentTexture(),
    atmosphere.getEnvironmentIntensity(),
  );
  const kadeView = createNeoView(
    materialLib.kade,
    atmosphere.getEnvironmentTexture(),
    atmosphere.getEnvironmentIntensity(),
    { hasCoatTails: false, hasSunglasses: false, outfit: 'courier', strikeTrail: true },
  );
  scene.add(neoView.carrier, kadeView.carrier);
  let heroView = kadeView;
  neoView.carrier.visible = false;

  function applyFirstPersonColors(): void {
    if (heroView === kadeView) {
      rig.setOutfitColors(materialLib.kade.coat.color, materialLib.kade.trouser.color);
    } else {
      rig.setOutfitColors(NEO_FIRST_PERSON_COLOR, NEO_FIRST_PERSON_COLOR);
    }
  }
  applyFirstPersonColors();

  const civilianCrowd = createCivilianCrowdRenderer(sim.civilians, materialLib);
  scene.add(civilianCrowd.group);
  const agentRenderer = createAgentRenderer(sim.agents, materialLib);
  scene.add(agentRenderer.group);

  const cameraRig = createCameraRigState();
  const getExcluded = (): Object3D[] =>
    heroView.actor.renderMode === 'shadow-only'
      ? [atmosphere.sky, heroView.actor.root]
      : [atmosphere.sky];
  const postProcessor = createPostProcessor({
    renderer,
    scene,
    camera,
    rig,
    getExcludedFromGtao: getExcluded,
    getExcludedFromCodeVision: getExcluded,
    isNeoVisible: () => heroView.actor.renderMode === 'visible',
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
        neoView.applyLoadedAsset(pack.models.neo, envMap, envIntensity);
      }
      if (pack.models.civilian) {
        civilianCrowd.applyLoadedAsset(pack.models.civilian, envMap, envIntensity);
      }
      if (pack.models.agent) {
        agentRenderer.applyLoadedAsset(pack.models.agent, envMap, envIntensity);
      }
    })
    .catch((err: unknown) => {
      console.warn('[characters] Asset loader failed; using procedural rig', err);
    });

  let sound: SoundEngine | null = null;
  let paused = true;
  let elapsed = 0;
  let realClock = 0;
  let hitFlashSec = 0;
  let eyeDrop = 0;

  const input = createInput({
    getMode: () => state.mode,
    isLocked: () => document.pointerLockElement === canvas,
    onToggleBulletTime: () => {
      if (sim.life === 'alive' && toggle(timeScale)) {
        sound?.setBulletTime(timeScale.active);
      }
    },
    onToggleCodeVision: () => {
      if (sim.life === 'alive') toggleCodeVisionState(codeVision);
    },
    onToggleHero: () => {
      const previousView = heroView;
      previousView.carrier.visible = false;
      heroView = previousView === kadeView ? neoView : kadeView;
      heroView.reset();
      heroView.actor.setRenderMode(previousView.actor.renderMode);
      heroView.carrier.visible = true;
      applyFirstPersonColors();
    },
    onToggleGuns: () => {
      if (sim.life === 'alive') toggleGunsEnabled(sim);
    },
    onToggleHelp: () => hud.toggleControls(),
    onToggleCamera: () => toggleCameraMode(cameraRig),
    onToggleDayNight: () => atmosphere.toggleDayNight(),
    onToggleRain: () => atmosphere.toggleRain(),
    onToggleColorGrade: () => postProcessor.toggleColorGrade(),
  });
  input.attach(window, document);

  // `T` (debug burst) is a dev-only affordance; production builds never forward it.
  function consumeCombat(): CombatInput {
    const combatInput = input.consumeCombatInput();
    if (!import.meta.env.DEV) combatInput.debugBurst = false;
    return combatInput;
  }

  const sinks = createFeedbackSinks({
    sim,
    fx,
    projectileFx,
    hud,
    agentRenderer,
    getSound: () => sound,
    onHitFlash: (seconds) => {
      hitFlashSec = seconds;
    },
  });

  const loop = createLoop(
    (stepDt) => {
      if (combat.hitStopTimer > 0) return;
      stepSimulation(
        sim,
        stepDt,
        { intent: input.consumeIntent(), combat: consumeCombat() },
        sinks,
      );
    },
    LOOP.fixedDt,
    LOOP.maxFrameSec,
  );

  const frameStats = createFrameStats();
  const flankArcs = createFlankArcs((source) =>
    hud.showHitArc(threatAngle(state.yaw, state.pos, source)),
  );

  function requestLock(onRefused: () => void): void {
    sound ??= createSoundEngine(new AudioContext());
    void sound.resume();
    Promise.resolve(canvas.requestPointerLock()).catch(onRefused);
  }

  jackIn.addEventListener('click', () => {
    requestLock(() => hud.showMessage(LOCK_REFUSED_MESSAGE));
  });

  reEnter.addEventListener('click', () => {
    resetSimulation(sim);
    agentRenderer.reset();
    heroView.reset();
    flankArcs.reset();
    codeVision.active = false;
    sound?.setCodeVision(false, paused);
    sound?.setBulletTime(false);
    hitFlashSec = 0;
    eyeDrop = 0;
    hud.showDeathScreen(false);
    requestLock(() => {
      hud.showStartScreen(true);
      hud.showMessage(LOCK_REFUSED_MESSAGE);
    });
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    paused = !locked;
    if (sim.life !== 'dead') hud.showStartScreen(!locked);
    if (locked) {
      hud.showMessage('');
      frameStats.reset();
    } else {
      input.resetHeld();
      sim.stoppingBullets = false;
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
        const buffered = consumeCombat();
        if (buffered.debugBurst) {
          triggerDebugBurst(sim.agents, state.pos);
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
    const dying = dyingProgress(sim);
    const frozen = paused || hitStopped || sim.life === 'dead';
    const lifeScale = sim.life === 'alive' ? 1 : DEATH.timeScale;
    const worldDt = frozen ? 0 : dt * timeScale.world * lifeScale;
    const rigDt = frozen ? 0 : dt * timeScale.player * lifeScale;
    eyeDrop = MathUtils.damp(
      eyeDrop,
      stuntEyeDrop(state.stunt),
      STUNT.eyeDropEase,
      rigDt,
    );
    eyePos.set(
      interpolatedPos.x,
      interpolatedPos.y +
        PLAYER.eyeHeight +
        bob -
        DEATH.eyeDrop * dying -
        eyeDrop * (1 - dying) * MathUtils.lerp(1, 0.35, cameraRig.blend),
      interpolatedPos.z,
    );
    atmosphere.update(state.pos, worldDt, frozen ? 0 : dt);
    syncEnvironment();

    realClock += dt;
    stepCodeVisionState(codeVision, dt);
    postProcessor.setCodeVision(codeVision.blend, realClock);
    projectileFx.setTracerBlend(codeVision.blend);
    sound?.setCodeVision(codeVision.active, paused);

    if (!paused) {
      if (!hitStopped) {
        projectileFx.sync(sim.projectiles, worldDt);
        flankArcs.update(
          dt,
          sim.life === 'alive' ? agentTargets(sim.agents) : [],
          state.pos,
          state.yaw,
        );
      }
      fx.update(worldDt, dt, eyePos);
      sound?.setFlightWind(speed, state.mode === 'flying', paused);
      sound?.setFreezeHum(
        sim.stoppingBullets,
        frozenProjectileCount(sim.projectiles),
        paused,
      );
    }
    hud.setThreats(activeAgentCount(sim.agents), sim.agents.defeatedCount);

    const viewPitch = MathUtils.lerp(previous.pitch, state.pitch, alpha);
    const viewYaw = MathUtils.lerp(previous.yaw, state.yaw, alpha);
    const viewRoll = MathUtils.lerp(previous.roll, state.roll, alpha);

    heroView.update(rigDt, interpolatedPos, dying, {
      yaw: viewYaw,
      pitch: viewPitch,
      roll: viewRoll,
      horizontalSpeed: Math.hypot(state.vel.x, state.vel.z),
      verticalVel: state.vel.y,
      forwardMove: sim.lastMove.z,
      strafeMove: sim.lastMove.x,
      mode: state.mode,
      wallSide: state.wallSide,
      combat,
      bulletTimeActive: timeScale.active,
      stoppingBullets: sim.stoppingBullets,
      stunt: state.stunt,
      vel: state.vel,
      realDt: dt,
    });
    civilianCrowd.sync(sim.civilians, worldDt);
    agentRenderer.sync(sim.agents, worldDt, frozen ? 0 : dt);

    const camFrame = computeCameraFrame(
      cameraRig,
      {
        interpolatedPos,
        eyePos,
        yaw: viewYaw,
        pitch: viewPitch,
        roll: viewRoll + DEATH.roll * dying,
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
    if (heroView.actor.renderMode !== camFrame.neoRenderMode) {
      heroView.actor.setRenderMode(camFrame.neoRenderMode);
    }
    postProcessor.setOverlayEnabled(camFrame.showFirstPersonRig);

    if (!paused && !hitStopped && camFrame.showFirstPersonRig) {
      rig.update(rigDt, {
        combat,
        mode: state.mode,
        speed,
        wallSide: state.wallSide,
        stoppingBullets: sim.stoppingBullets,
      });
    }

    const slowFactor = (1 - timeScale.world) / (1 - TIME.worldSlow);
    hud.setVignette(Math.max(0, Math.min(1, slowFactor)));
    hud.setFocus(timeScale.focus);
    hud.setHealth(combat.health);
    hud.setCrosshairState(crosshairStateFor(combat, hitFlashSec, sim.stoppingBullets));

    hud.drawSpeedLines(
      state.mode === 'flying' && speed > SUPERSONIC_VISUAL_SPEED
        ? Math.min(1, speed / FLIGHT.superSpeed)
        : 0,
    );

    renderer.shadowMap.needsUpdate = true;
    renderer.info.reset();
    postProcessor.render(dt);

    const report = paused ? null : frameStats.record(rawDt);
    if (report) {
      atmosphere.setRainScale(
        postProcessor.reportMedianFps(
          report.medianFps,
          report.clockSec,
          report.sampleCount,
        ),
      );
      if (import.meta.env.DEV) {
        hud.setStats(
          `${report.medianFps.toFixed(0)} FPS (median) · ${city.buildingMeshCount} building meshes · ${renderer.info.render.calls} calls`,
        );
      }
    }
  }

  requestAnimationFrame(frame);
}

main();
