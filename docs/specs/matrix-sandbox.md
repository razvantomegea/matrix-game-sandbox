# Matrix Sandbox — specification (Phases 1–2.1)

Durable behavior doc. Decision records: [ADR 0001](../adr/0001-architecture.md), [ADR 0002](../adr/0002-realism-rendering-and-characters.md). Dependencies as locked in `pnpm-lock.yaml` (three 0.186.1, @types/three 0.186.0, vite 8.3.4, typescript 7.0.2, vitest 5.0.3, biome 2.6.10, @playwright/test 1.64.0).

**Behavioral homes:**
- Movement: `src/player.ts` (`updatePlayer`, pure movement state machine) over `src/collision.ts` (world AABB grid query; `raycastWorld` is the single padded segment/ray test shared by `src/camera.ts` and `src/projectiles.ts`).
- Combat: `src/combat.ts` (`updateCombat`, `tickHitStop`, `evaluateIncomingHit`, `sweepMeleeHit`, `strikeEnvelope` (shared strike timing curve used by `src/rig.ts` and `src/characters/human-rig.ts`), temporary street `DummyState`; pure martial arts, parry, hit-stop, and health state machine with no Three.js meshes, Web Audio, or bullet physics).
- Projectiles: `src/projectiles.ts` (`updateProjectiles`, pure pooled projectile simulation; world hits via `raycastWorld(world, prevPos, pos, 0)`) synced to `src/projectile-fx.ts` (instanced bullets, pooled concentric shockwave ripples, temporary dummy mesh).
- First-person rig & audio: `src/rig.ts` (`createFirstPersonRig`, overlay `Scene` + `PerspectiveCamera`) and `src/audio.ts` (`createSoundEngine`, 100 % procedural Web Audio synthesis).
- Camera: `src/camera.ts` (`createCameraRigState`, `toggleCameraMode`, `computeCameraFrame`; pure FP↔TP blend, collision-aware boom, FOV/shoulder scaling; no Three.js scene objects).
- Post-processing: `src/postprocessing.ts` (`createPostProcessor`, `GuardedGtaoPass`, `OverlayCompositePass`, `MatrixGradingShader`, pure `selectComposerTargetFormat` / `collectGtaoExcludedObjects` / `stepPostProcessingState` / `evaluatePerformanceFallback`). Owns the whole frame render; `FirstPersonRig.renderScene` is composited by it.
- Characters (`src/characters/`): `materials.ts` (PBR `MeshPhysicalMaterial` library, procedural normal/roughness `DataTexture`s, per-material `envMap` scaling), `human-mesh.ts` (sculpted procedural humanoid joints/geometry), `human-rig.ts` (pose solver `updateHumanoidActor`, `stepCoatPhysics`, Neo `'shadow-only'`/`'visible'` render mode; reuses `strikeEnvelope`), `asset-loader.ts` (`virtual:character-models` discovery, `loadCharacterAssets`, Mixamo bone mapping), `civilians.ts` (20 reactive pedestrians, `claimNearestCivilian` Phase 3 seam, instanced crowd renderer).
- City & atmosphere: `src/city.ts` (paired PBR city maps, `setEnvironmentState`) and `src/atmosphere.ts` (Day/Night `Sky`, cached `PMREMGenerator` IBL, rain/wetness).
- Layout, config & wiring: `src/city-layout.ts` holds pure deterministic layout generation; `src/config.ts` holds gameplay tuning (purely visual constants stay beside their use); `src/main.ts` wires input → hit-stop gate → timescale → loop (player, combat, dummy, projectiles, civilians) → camera rig → fx/rain/atmosphere/Neo actor/civilian crowd/rig/audio → single `EffectComposer` render via `postProcessor.render(dt)` (no direct `renderer.render` or `rig.render` calls).

## Behavior

- **R-01 Start screen & startup failures:** digital-rain canvas (running only while `#start-screen` is visible, including the no-WebGL2 screen) and **JACK IN**. Clicking requests Pointer Lock and creates/resumes `SoundEngine` (`AudioContext`). Gaining Pointer Lock clears any prior start message; rejection or `pointerlockerror` displays the refusal message. Losing Pointer Lock (Esc) pauses simulation, drops held keys and mouse buttons, silences continuous audio loops, and shows the start screen again. No WebGL2 hides **JACK IN** and shows `"WebGL2 is required"`. Missing required DOM elements (`requireElement(id, ElementClass)`) or unavailable 2D canvas contexts (`get2dContext`) throw immediately at startup rather than rendering blank textures silently.
- **R-02 City:** `CITY.blocksX × CITY.blocksZ` blocks, seeded (`mulberry32`). Pure layout (`generateCityLayout`) runs before texture generation with the same PRNG stream. Every footprint is at least `CITY.minFootprint` m per axis; ground plane and asphalt texture repeat scale per axis, and downtown height falloff uses `max(CITY.blocksX, CITY.blocksZ)`. At most 3 building `InstancedMesh`es (glass curtain wall / fluted art-deco concrete / running-bond brick). Each archetype and the cracked-asphalt street (`MeshPhysicalMaterial`) carries paired **albedo (`CanvasTexture`) + normal + roughness (trilinear-mipmapped `DataTexture`)** maps (R-20). Rooftop props, streetlamps (with instanced additive ground light-pool planes), and neon signs are instanced; all textures are procedural with no external asset requests. The spawn intersection at `(0, 0)` stays clear.
- **R-03 Atmosphere:** `FogExp2`, ACES tone mapping (applied once by `OutputPass`; `renderer.toneMapping` stays `ACESFilmicToneMapping`), one shadow-casting directional light following the player (200 m frustum, 2048 map, snapped to 2 m; moon at night, sun by day), hemisphere fill, one `LineSegments` rain recycled around the player. Phase 2.1 makes this live: `N` toggles **Night ↔ Day** (physical `Sky` + sun, synced fog/`scene.background`), `scene.environment` is cached sky-only `PMREMGenerator` IBL, and `R` toggles **Rain ↔ Dry** wetness on asphalt/props (full detail in R-19). Startup stays Night + Rain with the fog-matched `0x0a140c` horizon.
- **R-04 Ground:** WASD relative to yaw (`PLAYER.walkSpeed`), Shift sprint (`PLAYER.sprintSpeed`), Space jump (`PLAYER.jumpVel`), gravity (`PLAYER.gravity`). Lands on street and rooftops. Vertical landing uses a swept check (`groundHeightAt(..., footY, prevFootY)`), so fast falls and dives never pass through roofs. Horizontal walls are resolved afterward.
- **R-05 Wall-run:** starts when airborne, sprinting, horizontal speed > `PLAYER.wallRunMinSpeed`, and a building face is within `PLAYER.wallRunReach` on the left or right. Gravity scales by `PLAYER.wallRunGravityScale` and camera rolls toward `±PLAYER.wallRunRoll`. Every wall-run step (including the entry step) checks for ground landing (`wallrun→ground`, emitting `land`). Ends after `PLAYER.wallRunMaxTime` s, when the wall is lost, or when Shift is released. Pressing Space wall-jumps away, resets double-tap history, and takes priority over flight launch.
- **R-06 Launch:** two non-repeat Space presses within `INPUT.doubleTapMs` in `ground` or `air` switch to `flying` with upward impulse `max(vel.y, PLAYER.jumpVel)` and emit `launch` (ring, shared-geometry dust burst, shake). Launching preserves `boomArmed` rather than forcing it true.
- **R-07 Flight:** no gravity; W/S along 3D camera forward (including pitch), A/D strafe, Space ascend, **C** (`KeyC`) descend; velocity damps toward target with `FLIGHT.accel`; idle bob `±FLIGHT.bobAmp`. Double-tap Space exits flight (`ground` if on/within `1e-3` m of a surface, else `air`) and consumes `jump` on that step so exiting on a surface leaves the player standing there without jumping. Surface contact resolves before walls: downward speed > `FLIGHT.diveImpactSpeed` triggers R-09 dive-bomb (`ground`); speed < `FLIGHT.landSpeed` lands gently (`ground`, emitting `land`); speeds in between zero downward `vel.y` and slide in `flying`. Horizontal wall contact in `flying` derives the contact normal from the push-out vector and removes only the velocity component going into the wall (preserving sideways slide and preventing pinned `boom`).
- **R-08 Supersonic:** Shift in flight targets `FLIGHT.superSpeed`, damps FOV toward `CAMERA.superFov`, shows speed lines, and damps camera roll toward unclamped `yawRate * FLIGHT.bankGain` before clamping the result to `±FLIGHT.maxBank` (giving consistent bank across 30, 60, and 120 FPS). Crossing `FLIGHT.boomSpeed` after wall resolution while `boomArmed` emits one `boom` with unit flight direction `dir`, spawning a cone aligned with `dir` whose scale grows from `2` to `8` and whose centre tracks `eyePos + dir * (scale + 2)` (open base 2 m ahead). `boomArmed` re-arms only once speed drops below `FLIGHT.boomSpeed * FLIGHT.boomRearmRatio` (`80 %`), including across flight exit and relaunch.
- **R-09 Dive-bomb:** `impact` event, crater decal (FIFO, max `FX.maxDecals`), shockwave ring, dust burst, camera shake, mode `ground`. Phase 3 Agents react through the same event seam.
- **R-10 Bullet Time:** non-repeat `Q` or `CapsLock` toggles. World and player scales ease exponentially (time constant `TIME.easeSec` real seconds) to `TIME.worldSlow` / `TIME.playerSlow`. Vignette follows. `SoundEngine.setBulletTime` sweeps the master low-pass filter and plays synthesized bass enter/exit sweeps. Focus drains at `TIME.drainPerSec` and refills at `TIME.refillPerSec` only while unpaused and outside hit-stop; at `0` it switches off; activation is refused when `focus < TIME.minFocus`.
- **R-11 HUD & frame loop:** reactive `#crosshair` (`data-state`: `idle`, `hit` combo pulse, `parry` gold/green flash, `guard` rotated diamond, `palm` bullet-stop ring), Focus bar, live Health bar (`setHealth`), non-repeat `H` toggles the controls panel (including Phase 2 combat, `E` bullet-stop, and `T` dummy burst bindings, plus the Phase 2.1 line **`V` FP/TP camera · `N` Day/Night · `R` Rain/Dry · `G` Matrix/Natural color**). Non-repeat `KeyV` / `KeyN` / `KeyR` / `KeyG` (only while Pointer Lock is active) fire `onToggleCamera` / `onToggleDayNight` / `onToggleRain` / `onToggleColorGrade`; `KeyC` remains Flight Descend. `main.ts` caps frame delta once at `LOOP.maxFrameSec` for hit-stop, focus, fixed-step simulation, and FX; `renderer.info.reset()` runs once before `postProcessor.render(dt)` (the single `EffectComposer` render) so dev stats report whole-frame draw calls. **FPS statistics:** uncapped frame times are collected over a rolling 60 s window of unpaused frames in **all builds** (not only dev), refreshed once per second and restarted on resume; the median feeds NF-01 automatic fallback (`postProcessor.reportMedianFps`), while the `#stats` HUD text is shown only under `import.meta.env.DEV`.
- **R-12 Martial Arts & Parry:** available in all movement modes (`ground`, `air`, `wallrun`, `flying`). Left Click (`LMB`) chains a 4-hit Wing Chun combo (`COMBAT.comboSteps = 4`: alternating vertical-fist punches, whipped palm-hook, and double-palm finisher with `COMBAT.finisherDamage`, `COMBAT.finisherKnockback`, and `COMBAT.finisherRecoverySec`), buffering strikes pressed mid-attack (`COMBAT.bufferWindowSec`) and chaining within `COMBAT.comboWindowSec` before resetting to step 1. `F` or Middle Click (`MMB`) executes a push/roundhouse kick (`COMBAT.kickRange`, `COMBAT.kickDamage`, `COMBAT.kickKnockback`). Right Click (`RMB`, `contextmenu` suppressed while locked) holds Guard and opens a `180 ms` (`COMBAT.parryWindowSec = 0.18`) Perfect Parry window when `guardCooldownTimer === 0`. Frontal incoming bullets or melee hits within the `180 ms` window resolve as `'parried'` (`0` damage, `60 ms` real-time hit-stop via `COMBAT.hitStopSec = 0.06`, radial gold/green sparks, directional camera punch, metallic parry clang, and a `COMBAT.counterWindowSec` counter window multiplying the next attack's damage by `COMBAT.counterDamageMultiplier = 1.5`). Frontal hits after `180 ms` while holding Guard resolve as `'blocked'` (`COMBAT.guardedDamageFactor = 0.2`, dealing `0.02` chip damage per bullet). Unblocked bullets deal `COMBAT.bulletDamage = 0.1` chip damage, and Health regenerates to `1.0` at `COMBAT.regenPerSec` after `COMBAT.regenDelaySec = 3` s without damage (no death screen until Phase 3). A temporary street training dummy at `(0, 0, -8)` (`COMBAT.dummyZ`) recoils along a damped spring on melee hits and fires a 3-round burst toward the player on non-repeat `T`.
- **R-13 Bullet Stopping & Projectiles:** fixed pool of `PROJECTILE.maxCount = 48` slots (`'flying' | 'frozen' | 'falling' | 'dead'`), recycling the oldest slot on overflow. Holding `E` (`KeyE`) while Bullet Time is active (`canStopBullets(stopBullets, timeScale.active)`) raises the player's palm using existing Focus drain (no extra drain) and freezes `'flying'` bullets inside the forward cone (`PROJECTILE.freezeRange`, `PROJECTILE.freezeCosHalfAngle`), holding them at `anchorPos` with micro-jitter (`PROJECTILE.freezeJitter`). Releasing `E` or exiting Bullet Time (including Focus reaching `0`) transitions all `'frozen'` bullets to `'falling'`, dropping harmlessly under `PLAYER.gravity` until hitting the street or a building. Flying bullets emit pooled concentric shockwave ripple rings scaled by Bullet Time slow intensity and resolve swept segment collisions against player capsule and world AABBs/ground. **World hits use the shared `raycastWorld(world, prevPos, pos, 0)`** (see Contracts). *Intentional delta vs Phase 2:* `raycastWorld` rejects on-face outward starts (`tMin === 0` with `(target − origin) · entryNormal >= 0`), whereas the former private `segmentBoxHitT` could return `t = 0` for that rare geometry; normal exterior entry and ground kills are equivalent.
- **R-14 First-Person Rig:** articulated 3D trenchcoat sleeves, leather-gloved hands, and kicking leg rendered in a dedicated overlay `Scene` + `PerspectiveCamera` (`near = 0.03`, `far = 5`). Since Phase 2.1 the rig is drawn by `OverlayCompositePass` (R-20) **only while `showFirstPersonRig` is true** (camera blend `< CAMERA.fpHideThreshold = 0.35`): it renders `FirstPersonRig.renderScene` into a dedicated cleared `overlayTarget` and composites it over the scene. In FP, Neo's full-body actor runs in `'shadow-only'` mode (casts directional shadow onto the street; no color, depth, or GTAO normals written). `FirstPersonRig.render` (`clearDepth()` + `renderScene`) is retained but not used by the main loop. Merged limb geometries keep normal rendering to 4 overlay draw calls (+2 during kicks) with dedicated rig lighting and damped procedural pose blending across movement, supersonic flight, 4-hit Wing Chun strikes, kicks, crossed-forearm guard/parry snap, and open-palm bullet stopping.
- **R-15 Procedural Web Audio:** `SoundEngine` (`src/audio.ts`) synthesizes 100 % procedural audio via Web Audio API with zero external assets: pitch-scaled punch and kick whooshes, layered sub-thud + noise-crunch impacts, 3-partial metallic parry clang, supersonic pistol crack, Doppler flyby whiz, casing drop pings, flight launch/sonic boom/impact blasts, speed-scaled flight wind rush, detuned sub-harmonic bullet-freeze hum, and a master low-pass filter sweep (`20000 Hz ↔ 680 Hz`) with bass enter/exit sweeps on Bullet Time transitions.
- **R-16 First-Person / Third-Person camera (`V`):** non-repeat `KeyV` toggles `targetMode` `'fp' ↔ 'tp'`; `blend` eases exponentially (`CAMERA.transitionEase = 10`, snapping within `1e-3`) and the position/orientation weight is `w = smoothstep(blend)`. Startup is FP (`blend = 0`) and is bit-identical to the Phase 2 eye pose. Yaw blends along the shortest angular delta, so there is no 360° spin when `|yaw| > π`.
  - *Example:* at `pos = (0, 0, 0)`, `yaw = 0`, `pitch = 0` on foot, the TP pose converges from FP eye `(0, 1.7, 0)` to `(0.42, 1.78, 3.2)` (`pivot = (0, 1.52, 0)` + `tpHeightOffset 0.26`) aimed at `lookPoint = (0, 1.52, −16)`. In supersonic flight (`speed = 220 m/s`) the shoulder offset scales to `15 %` (`0.063 m`), the boom widens to `4.6 m`, FOV adds `+6°` (`CAMERA.tpSuperFovBoost`) to `baseFov`, and `roll` follows `state.roll`.
  - *Collision:* the boom is swept with `raycastWorld(world, pivot, desiredTpPos, CAMERA.tpCollisionRadius = 0.22)`. On obstruction the normalized `currentFraction` is pulled in (`CAMERA.tpPullInEase = 28`) and hard-clamped to `hit.t`; when clear it recovers toward `1` (`CAMERA.tpRecoverEase = 8`). While `w > 0`, `position.y >= 0.22`, so the camera never enters a building `Box` or goes below the street.
  - *Visibility:* `blend < 0.35` → `FirstPersonRig` shown via `OverlayCompositePass`, Neo `'shadow-only'`; `blend >= 0.35` → `FirstPersonRig` hidden, Neo full animated body + coat in `'visible'` mode at `loop.alpha`-interpolated transforms.
- **R-17 Realistic humans & drop-in `.glb` loader:**
  - *Materials* (`src/characters/materials.ts`, `MeshPhysicalMaterial`, deterministic trilinear-mipmapped `DataTexture` normal/roughness maps): micro-pore skin (`sheen 0.35`, `sheenColor 0xd89b7c`, `sheenRoughness 0.65`, `roughness 0.58`, `ior 1.42`), matte woven wool/suit fabric (`sheen 0.22`, `sheenRoughness 0.82`, `roughness 0.78`), polished boot/glove leather (`clearcoat 0.28`, `roughness 0.36`), and `clearcoat 1.0` sunglasses (`roughness 0.06`) with explicit `envMap` and `envMapIntensity = 1.8 × envIntensity` set by `setEnvironment`. Neo owns dedicated material instances separate from the civilian presets.
  - *Rig:* sculpted procedural humanoid (`human-mesh.ts`: hips/spine/chest/neck/head/jaw/hair, arms/forearms/hands, thighs/calves/shoes, collar/lapels/tie, sunglasses; merged per rigid bone, shadow cast + receive) driven by `updateHumanoidActor` from movement + `CombatState` (reusing `strikeEnvelope`): idle breathing, stride with counter-arm swing, wall-run tilt, guard stance, open-palm bullet stop, 4-hit Wing Chun, high kick with torso counter-lean, horizontal supersonic flight posture, Bullet Time dodge lean. Three trenchcoat tail panels run a spring-damper (`stepCoatPhysics`) reacting to horizontal speed, vertical velocity, kick impulse, and supersonic flutter with `panelPitch ∈ [0.04, 1.38] rad` (never inverting through the legs).
  - *Optional `.glb` drop-ins:* files in `public/models/` named `neo.glb`, `agent.glb`, `civilian.glb` (roles `neo | agent | civilian`) are discovered at dev/build time through `virtual:character-models` and loaded with `GLTFLoader` from `/models/<role>.glb`; meshes get shadow flags and the active `envMap`, and embedded `AnimationClip`s (`AnimationMixer`) or Mixamo bones (`mixamorigHips`, `mixamorig:LeftForeArm`, …) are bound. A missing role makes **zero** requests, warnings, or 404s and uses the procedural rig. A corrupt/rejected `.glb` is captured in `pack.errors`, logged via `console.warn` in `main.ts` (plus a `.catch` boundary on the loader promise), and gameplay continues on the procedural rig. No copyrighted `.glb` is committed.
- **R-18 Reactive NYC civilians & Phase 3 Agent seam:** `CIVILIAN.count = 20` deterministic pedestrians (business suits, wool overcoats, casual jackets; varied skin/hair; heights `1.66..1.88 m`; walk `1.15..1.75 m/s`) patrol block-perimeter sidewalks (`±2.2 m` outside lot bounds) and recycle to nearby sidewalk segments beyond `CIVILIAN.activeRadius = 95 m` (never recycling claimed slots). Every step calls `resolveCollisions(world, agent.pos, CIVILIAN.radius)` so civilians never end inside a building box.
  - *Reactions:* a `launch` within `45 m` (`lookUpRadius`) → `'look_up'` for `2.2 s` (walk halts, head pitches up); `impact`, `boom`, dummy gunfire, or player melee swings within `55 m` (`panicRadius`) → `'flee'` for `4.5 s` at `4.8 m/s` away from the hazard origin, steering around building AABBs. Sim steps with `worldDt`, so civilians freeze during hit-stop.
  - *Takeover:* `claimNearestCivilian(system, pos, maxRadius?)` claims the nearest active unclaimed civilian within `maxRadius`, sets its state `'claimed'`, hides its crowd mesh, and returns `{ id, index, pos, yaw, height }` (or `null`). Repeated calls skip claimed slots. No Agent AI or morph VFX exists yet (Phase 3).
- **R-19 Day / Night (`N`), Rain / Wetness (`R`) & live IBL:**
  - *Night (default, `dayBlend = 0`):* `sky.visible = false`, `scene.background` equals `scene.fog.color` (`FogExp2(0x0a140c, 0.0045)`, preserving seamless horizon silhouettes), cool moon light `0xb2ffd6` at intensity `1.85`, lit windows, active streetlamp heads and ground light pools.
  - *Day (`dayBlend = 1`):* physical Preetham `Sky` visible (`sky.visible = dayBlend > 0.01`) with sun at `38°` elevation / `145°` azimuth, warm sun `0xfff4e0` at intensity `3.4`, haze `FogExp2(0x9ab8cc, 0.00085)` with synced `scene.background`, lamps and ground pools off, window emissive scaled to `0.06×`. `dayBlend` eases with `ATMOSPHERE.dayTransitionEase = 2.2`.
  - *IBL:* two sky-only `PMREMGenerator` targets (`nightEnvRT`, `dayEnvRT`, sun disc hidden during the bake) are created once at startup. `scene.environment` swaps across `dayBlend = 0.5`; `scene.environmentIntensity` interpolates `0.55` (night) → `1.15` (day). The active texture is also assigned to `material.envMap` with per-material `envMapIntensity` on glass curtain walls, sunglasses, and asphalt (see Invariants).
  - *Rain (`R`):* non-repeat `KeyR` toggles `'rain' ↔ 'dry'`, easing `wetness` (`ATMOSPHERE.wetTransitionEase = 1.8`): rain `LineSegments` fade and hide when dry; asphalt `roughness 0.42 → 0.92`, `clearcoat 0.65 → 0`, `envMapIntensity 1.25·envInt → 0.22·envInt`; `rainScale` can halve active rain segments (NF-01 stage 2).
- **R-20 Paired PBR city maps & photorealistic post-processing (`G`):**
  - *Pass chain* (`src/postprocessing.ts`, `EffectComposer` over a `WebGLRenderTarget` whose type/samples come from `selectComposerTargetFormat`): (1) `RenderPass`; (2) `GuardedGtaoPass`; (3) `OverlayCompositePass`; (4) `UnrealBloomPass` (`strength 0.28`, `radius 0.35`, `threshold 0.92`); (5) `OutputPass` (ACES + sRGB, applied once); (6) `ShaderPass(MatrixGradingShader)`.
  - *Color grade (`G`):* non-repeat `KeyG` eases `gradeBlend` (`POST.gradeEase = 4`) between **Cinematic Matrix Green** (default `1`, day/night-aware emerald shadows and jade midtones) and **Natural Photorealistic** (`0`). The shader adds a baseline lens vignette (`POST.vignetteIntensity = 0.22`); the DOM `#vignette` still layers the Bullet Time focus overlay (R-10).
  - *Observable changes vs Phase 2:* no direct `renderer.render` / `rig.render` in the main loop; FPS median runs in all builds (R-11); startup defaults are **FP + Night + Rain + Matrix Green**.
- **NF-01 (frame budget & two-stage graceful degradation):** Chrome stable, 1920×1080, Intel Iris Xe class GPU, default config, 20 active civilians + Neo + `EffectComposer` in both Day and Night over 60 s of supersonic flight and active combat + 3-round bullet burst with shockwave rings → rolling 60 s median ≥ 55 FPS, ≤ 3 building `InstancedMesh`es, and bounded projectile pool (`PROJECTILE.maxCount = 48`). *Degradation:* when the median is `< POST.fpsFallbackThreshold (55)` with `statsClockSec >= 5` and `>= 120` samples (`lastFallbackAtSec` is reset to `0` if `statsClockSec` moves backwards after a Pointer Lock pause/resume), `evaluatePerformanceFallback` applies **Stage 1** `gtaoEnabled = false` (keeps bloom, ACES, grading); if still `< 55` after a further `POST.fpsCooldownSec = 5` s, **Stage 2** `rainScale = 0.5` (active rain segments `10000 → 5000`). Further reduction (`CITY.blocks*`) remains a manual tuning step. **Measured result:** automated checks confirm ≤ 3 building `InstancedMesh`es (`city.test.ts`), the 48-slot projectile cap (`projectiles.test.ts`), and fallback hysteresis (`postprocessing.test.ts`); Phase 1 manual browser playtest (2026-12-16) sustained 60 FPS (≥ 55 FPS met). The Phase 2.1 1080p Iris Xe median has **not yet been measured** manually.
- **NF-02 (zero-404 & network isolation):** production bundle (`pnpm build && pnpm test:e2e`) with an empty or absent `public/models/` → 0 external HTTP requests, 0 local 404s, 0 `console.error`, 0 `pageerror`.
- **NF-03 (zero-hitch Day/Night reflection swap):** pressing `N` during unpaused play only switches between the pre-baked `nightEnvRT` / `dayEnvRT` targets, with 0 synchronous `PMREMGenerator.fromScene` calls inside the animation loop.

## Input rules

`event.repeat` is ignored for discrete actions (double-tap Space, `Q`/`CapsLock`, `H`, `F`, `T`, and Phase 2.1 `V` camera, `N` Day/Night, `R` Rain/Dry, `G` color grade, which fire only while Pointer Lock is active). Space during `wallrun` wall-jumps, clears double-tap history, and never launches flight. Double-tap Space exiting flight consumes `jump` on that step. Flight descent uses `C` (`KeyC`) so `W + C` never triggers Chrome's `Ctrl+W`. Combat input is consumed separately via `consumeCombatInput()` (leaving `consumeIntent()` unchanged): `LMB` (`button === 0`) queues `punch`, `MMB` (`button === 1`, `preventDefault()`) or non-repeat `KeyF` queues `kick`, `RMB` (`button === 2`) holds `guard` (`contextmenu` suppressed while Pointer Lock is active), `KeyE` holds `stopBullets`, and non-repeat `KeyT` queues `fireDummy`. `resetHeld()` clears all held keys, held mouse buttons, and queued combat actions.

## State machine (`src/player.ts`)

`Mode = 'ground' | 'air' | 'wallrun' | 'flying'`.
`updatePlayer` applies `yawDelta` and clamps `pitch` to `±1.55` rad, handles flight toggle outside `wallrun`, and dispatches one handler per mode, resolving vertical landing before horizontal walls.

Transitions:
- `ground→air`: Space jump, or walking off an edge (`pos.y > ground + 0.05`)
- `air→wallrun`: R-05 entry criteria met
- `wallrun→ground`: touching ground with `vel.y <= 0` (including on the entry step), emitting `land`
- `wallrun→air`: `wallRunMaxTime` reached, wall lost, Shift released, horizontal speed below `0.5 * wallRunMinSpeed`, or Space wall-jump (`doubleTap` ignored)
- `ground|air→flying`: `doubleTap` (emits `launch`, preserves `boomArmed`)
- `flying→ground`: `doubleTap` on surface (`jump` consumed, no event), gentle touchdown (`speed < landSpeed`, emits `land`), or dive-bomb (`downSpeed > diveImpactSpeed`, emits `impact`)
- `flying→air`: `doubleTap` above surface
- `air→ground`: landing with `vel.y <= 0` (emits `land`)

## Event & combat contracts (Phase 3 seams)

```ts
export type GameEvent =
  | { type: 'launch' | 'impact' | 'land'; pos: Vector3; strength: number }
  | { type: 'boom'; pos: Vector3; strength: number; dir: Vector3 };

export type AttackKind = 'punch' | 'finisher' | 'kick';

export interface MeleeTarget {
  id: string;
  pos: Vector3;
  radius: number;
  height: number;
}

export interface HitEvent {
  targetId: string;
  attack: AttackKind;
  comboStep: number;
  damage: number;
  knockback: Vector3;
  hitPos: Vector3;
  counter: boolean;
}

export interface IncomingHit {
  kind: 'bullet' | 'melee';
  damage: number;
  origin: Vector3;
  dir: Vector3;
}

export type ParryOutcome = 'parried' | 'blocked' | 'hit';

export interface ParryResult {
  outcome: ParryOutcome;
  damageTaken: number;
  hitStopSec: number;
}
```

- `GameEvent` strengths: `launch = 1`, `boom = 1` (`dir` = unit velocity at crossing), `impact = min(3, downSpeed / FLIGHT.diveImpactSpeed)`, `land = min(1, max(0, downSpeed) / PLAYER.jumpVel)`. `main.ts` forwards events to `fx.onEvent` (exhaustive `never` check) and `sound.onGameEvent`.
- Outgoing melee hits: `sweepMeleeHit` selects the nearest `MeleeTarget` within range (`COMBAT.meleeRange` or `COMBAT.kickRange`) and forward cone (`COMBAT.meleeCosHalfAngle`), emitting one `HitEvent` per active attack phase.
- Incoming hits: both projectiles and future Phase 3 Agent melee attacks call `evaluateIncomingHit(combat, hit, playerForward)` to resolve `ParryResult` (`'parried' | 'blocked' | 'hit'`), hit-stop, counter window, and chip health damage uniformly.

## Phase 2.1 contracts

```ts
// src/collision.ts
export interface RaycastHit { t: number; point: Vector3; normal: Vector3 }
export function raycastWorld(w: World, origin: Vector3, target: Vector3, padding = 0): RaycastHit | null;

// src/combat.ts
export function strikeEnvelope(state: CombatState): number;

// src/characters/civilians.ts
export type CivilianBehaviorState = 'walk' | 'look_up' | 'flee' | 'claimed';
export interface ClaimedCivilian { id: string; index: number; pos: Vector3; yaw: number; height: number }
export function notifyCivilianHazard(system, kind: 'launch' | 'impact' | 'boom' | 'gunfire' | 'combat', origin: Vector3): void;
export function claimNearestCivilian(system: CivilianSystem, pos: Vector3, maxRadius?: number): ClaimedCivilian | null;

// vite.config.ts virtual module (typed in src/vite-env.d.ts)
declare module 'virtual:character-models' { export const availableCharacterModels: readonly string[] }
```

- **`raycastWorld`:** segment `P(t) = origin + (target − origin)·t`, `t ∈ [0, 1]`, `pad = max(0, padding)`. Returns the smallest-`t` hit over the ground plane `y = pad` and every building box expanded by `pad` (box top is `height + pad`), found via the `w.grid` cells overlapping the segment's padded XZ bounds (deduplicated). A strict interior start returns `t = 0` with the outward normal of the nearest expanded face. Slab entry rejects grazing/outward contacts (`tMax <= tMin`, or `tMin === 0` and `(target − origin) · entryNormal >= 0`). Ground: `origin.y < pad` (or `origin.y <= pad` with `target.y < origin.y`) → `t = 0`; otherwise `t = (origin.y − pad) / (origin.y − target.y)` when the segment reaches `y = pad`; normal `(0, 1, 0)`. Returns `null` when nothing is hit. Consumers: `computeCameraFrame` (`padding = CAMERA.tpCollisionRadius`) and `src/projectiles.ts` (`padding = 0`).
- **`strikeEnvelope`:** the single strike timing curve (negative windup, `1` at active peak, decaying recovery, `0` when attack is `'none'`); lives in `src/combat.ts` and is imported by `src/rig.ts` and `src/characters/human-rig.ts`.
- **`claimNearestCivilian`:** see R-18. Marks the slot `'claimed'` (idempotent: a second call skips it) and returns `null` if no active unclaimed civilian is within `maxRadius`.
- **`virtual:character-models`:** a minimal Vite plugin (`characterModelsPlugin()` in `vite.config.ts`) exports the raw filenames in `<root>/public/models` (`[]` if the directory is absent; dev watcher invalidates on change). Role filtering and validation stay in type-checked `src/characters/asset-loader.ts`: `parseAvailableCharacterModels` accepts `'neo.glb'` or `'neo'` and returns deduplicated sorted roles; `loadCharacterAssets(entries?, loadGltf?)` calls `loadGltf('/models/<role>.glb')` only for discovered roles and records rejections as `{ role, message }` in `pack.errors` without throwing.
- **Camera & atmosphere/post seams:** `computeCameraFrame(rig, input, world, dt) → { position, pitch, yaw, roll, fov, showFirstPersonRig, neoRenderMode }`; `Atmosphere` exposes `toggleDayNight`, `toggleRain`, `setRainScale`, `getEnvironmentTexture`, `getEnvironmentIntensity`, `update(focusPos, worldDt, realDt)`; `city.setEnvironmentState({ dayBlend, wetness, envMap?, envIntensity? })`; `PostProcessor` exposes `toggleColorGrade`, `setDayBlend`, `setOverlayEnabled`, `reportMedianFps(...) → rainScale`, `resize`, `render(dt)`.

## Gameplay tuning (`src/config.ts`)

| Group | Key | Value |
| --- | --- | --- |
| `LOOP` | `fixedDt` | `1 / 120` |
| `LOOP` | `maxFrameSec` | `0.25` |
| `INPUT` | `doubleTapMs` | `280` |
| `INPUT` | `mouseSens` | `0.002` |
| `PLAYER` | `walkSpeed` | `7` |
| `PLAYER` | `sprintSpeed` | `16` |
| `PLAYER` | `jumpVel` | `14` |
| `PLAYER` | `gravity` | `30` |
| `PLAYER` | `eyeHeight` | `1.7` |
| `PLAYER` | `radius` | `0.4` |
| `PLAYER` | `wallRunMinSpeed` | `9` |
| `PLAYER` | `wallRunReach` | `0.8` |
| `PLAYER` | `wallRunGravityScale` | `0.15` |
| `PLAYER` | `wallRunRoll` | `0.12` |
| `PLAYER` | `wallRunMaxTime` | `1.6` |
| `PLAYER` | `airEase` | `8` |
| `PLAYER` | `rollEase` | `12` |
| `PLAYER` | `wallRunRollEase` | `14` |
| `FLIGHT` | `speed` | `40` |
| `FLIGHT` | `superSpeed` | `220` |
| `FLIGHT` | `boomSpeed` | `150` |
| `FLIGHT` | `boomRearmRatio` | `0.8` |
| `FLIGHT` | `accel` | `4` |
| `FLIGHT` | `landSpeed` | `6` |
| `FLIGHT` | `diveImpactSpeed` | `60` |
| `FLIGHT` | `maxBank` | `0.5` |
| `FLIGHT` | `bankGain` | `0.15` |
| `FLIGHT` | `bankEase` | `10` |
| `FLIGHT` | `bobAmp` | `0.15` |
| `CAMERA` | `fov` | `75` |
| `CAMERA` | `superFov` | `100` |
| `CAMERA` | `fovEase` | `8` |
| `CAMERA` | `superFovEase` | `6` |
| `CAMERA` | `tpDistance` | `3.2` |
| `CAMERA` | `tpSuperDistance` | `4.6` |
| `CAMERA` | `tpShoulderOffset` | `0.42` |
| `CAMERA` | `tpPivotHeight` | `1.52` |
| `CAMERA` | `tpHeightOffset` | `0.26` |
| `CAMERA` | `tpLookDistance` | `16` |
| `CAMERA` | `tpCollisionRadius` | `0.22` |
| `CAMERA` | `transitionEase` | `10` |
| `CAMERA` | `tpPullInEase` | `28` |
| `CAMERA` | `tpRecoverEase` | `8` |
| `CAMERA` | `tpSuperFovBoost` | `6` |
| `CAMERA` | `fpHideThreshold` | `0.35` |
| `TIME` | `worldSlow` | `0.15` |
| `TIME` | `playerSlow` | `0.45` |
| `TIME` | `easeSec` | `0.35` |
| `TIME` | `drainPerSec` | `0.12` |
| `TIME` | `refillPerSec` | `0.06` |
| `TIME` | `minFocus` | `0.1` |
| `CITY` | `blocksX` | `20` |
| `CITY` | `blocksZ` | `20` |
| `CITY` | `blockSize` | `60` |
| `CITY` | `streetWidth` | `20` |
| `CITY` | `minFootprint` | `16` |
| `CITY` | `minH` | `30` |
| `CITY` | `maxH` | `260` |
| `CITY` | `seed` | `1999` |
| `RAIN` | `count` | `10000` |
| `RAIN` | `area` | `120` |
| `FOG` | `color` | `0x0a140c` |
| `FOG` | `density` | `0.0045` |
| `FX` | `launchShake` | `0.6` |
| `FX` | `boomShake` | `0.3` |
| `FX` | `impactShake` | `0.9` |
| `FX` | `landShake` | `0.15` |
| `FX` | `maxDecals` | `16` |
| `COMBAT` | `comboSteps` | `4` |
| `COMBAT` | `strikeWindupSec` | `0.05` |
| `COMBAT` | `strikeActiveSec` | `0.07` |
| `COMBAT` | `strikeRecoverySec` | `0.1` |
| `COMBAT` | `finisherRecoverySec` | `0.2` |
| `COMBAT` | `comboWindowSec` | `0.32` |
| `COMBAT` | `bufferWindowSec` | `0.18` |
| `COMBAT` | `kickWindupSec` | `0.08` |
| `COMBAT` | `kickActiveSec` | `0.1` |
| `COMBAT` | `kickRecoverySec` | `0.22` |
| `COMBAT` | `meleeRange` | `2.6` |
| `COMBAT` | `kickRange` | `3.1` |
| `COMBAT` | `meleeCosHalfAngle` | `0.55` |
| `COMBAT` | `punchDamage` | `0.18` |
| `COMBAT` | `finisherDamage` | `0.32` |
| `COMBAT` | `kickDamage` | `0.35` |
| `COMBAT` | `counterDamageMultiplier` | `1.5` |
| `COMBAT` | `punchKnockback` | `3.5` |
| `COMBAT` | `finisherKnockback` | `7.5` |
| `COMBAT` | `kickKnockback` | `11` |
| `COMBAT` | `parryWindowSec` | `0.18` |
| `COMBAT` | `guardCooldownSec` | `0.12` |
| `COMBAT` | `hitStopSec` | `0.06` |
| `COMBAT` | `counterWindowSec` | `0.65` |
| `COMBAT` | `bulletDamage` | `0.1` |
| `COMBAT` | `guardedDamageFactor` | `0.2` |
| `COMBAT` | `regenDelaySec` | `3` |
| `COMBAT` | `regenPerSec` | `0.35` |
| `COMBAT` | `dummyZ` | `-8` |
| `COMBAT` | `dummyRadius` | `0.45` |
| `COMBAT` | `dummyHeight` | `1.8` |
| `COMBAT` | `dummyReturnSpring` | `12` |
| `COMBAT` | `dummyDamping` | `6.5` |
| `PROJECTILE` | `maxCount` | `48` |
| `PROJECTILE` | `speed` | `38` |
| `PROJECTILE` | `maxLifetimeSec` | `4` |
| `PROJECTILE` | `hitRadius` | `0.45` |
| `PROJECTILE` | `burstCount` | `3` |
| `PROJECTILE` | `burstIntervalSec` | `0.12` |
| `PROJECTILE` | `freezeRange` | `14` |
| `PROJECTILE` | `freezeCosHalfAngle` | `0.5` |
| `PROJECTILE` | `freezeJitter` | `0.035` |
| `PROJECTILE` | `rippleIntervalSec` | `0.06` |
| `CIVILIAN` | `count` | `20` |
| `CIVILIAN` | `radius` | `0.36` |
| `CIVILIAN` | `walkSpeedMin` | `1.15` |
| `CIVILIAN` | `walkSpeedMax` | `1.75` |
| `CIVILIAN` | `fleeSpeed` | `4.8` |
| `CIVILIAN` | `activeRadius` | `95` |
| `CIVILIAN` | `spawnMinRadius` | `18` |
| `CIVILIAN` | `lookUpRadius` | `45` |
| `CIVILIAN` | `panicRadius` | `55` |
| `CIVILIAN` | `lookUpSec` | `2.2` |
| `CIVILIAN` | `fleeSec` | `4.5` |
| `ATMOSPHERE` | `dayTransitionEase` | `2.2` |
| `ATMOSPHERE` | `wetTransitionEase` | `1.8` |
| `ATMOSPHERE` | `sunElevationDeg` | `38` |
| `ATMOSPHERE` | `sunAzimuthDeg` | `145` |
| `ATMOSPHERE` | `dayFogColor` | `0x9ab8cc` |
| `ATMOSPHERE` | `dayFogDensity` | `0.00085` |
| `ATMOSPHERE` | `nightEnvIntensity` | `0.55` |
| `ATMOSPHERE` | `dayEnvIntensity` | `1.15` |
| `POST` | `bloomStrength` | `0.28` |
| `POST` | `bloomRadius` | `0.35` |
| `POST` | `bloomThreshold` | `0.92` |
| `POST` | `gradeEase` | `4` |
| `POST` | `vignetteIntensity` | `0.22` |
| `POST` | `fpsFallbackThreshold` | `55` |
| `POST` | `fpsWarmupSec` | `5` |
| `POST` | `fpsMinSamples` | `120` |
| `POST` | `fpsCooldownSec` | `5` |

## Invariants

- The 120 Hz fixed step with `LOOP.maxFrameSec = 0.25` bounds simulation work to at most 30 steps per frame and caps focus drain and FX aging on long tab-switch gaps.
- Lateral tunnelling: ≤ 2.5 m per step at ≤ 300 m/s against footprints ≥ 16 m.
- Vertical tunnelling: prevented by swept `groundHeightAt` running before horizontal `resolveCollisions`.
- Wall contact removal applies only in `flying`, so angled airborne approaches to wall-runs are unaffected.
- Hit-stop freeze gating: `combat.hitStopTimer` (`60 ms`) ticks in real time *before* the simulation gate (and halts any remaining sub-steps on the parry frame), freezing player, projectile, dummy, atmosphere, and rig motion while preserving buffered combat input (`punch`/`kick`/`fireDummy`), audio playback, and real-time camera shake/punch decay.
- Pooled projectiles & swept hits: `ProjectileSystem` never exceeds `PROJECTILE.maxCount` (`48`) slots and tests swept line segments (via `raycastWorld`) against building AABBs/ground and the player cylinder so bullets cannot tunnel across thin steps.
- Overlay depth isolation & call accounting: first-person limbs never clip into walls because `FirstPersonRig` is rendered in its own overlay scene/camera (`0.03..5 m`) into a separate `overlayTarget`, leaving the main camera's `0.1..1200 m` depth buffer untouched; `renderer.info.autoReset = false` with one `renderer.info.reset()` per frame keeps dev draw-call stats whole-frame. (Phase 2's `renderer.autoClear = false` / `clearDepth()` two-pass sequence is superseded by the composer; see below.)
- **Single shadow-map pass per frame:** `renderer.shadowMap.autoUpdate = false`; `main.ts` sets `needsUpdate = true` once per frame before `postProcessor.render`, so `GTAOPass`'s normal override pass never re-renders the 2048×2048 shadow map.
- **Premultiplied-alpha MSAA overlay composite:** Three.js `0.186.1` invalidates multisampled color attachments after each `renderer.render()` and resolves MSAA over `(0,0,0,0)` as premultiplied. `OverlayCompositePass` therefore clears a dedicated `overlayTarget` (color + depth, `(0,0,0,0)`), calls `FirstPersonRig.renderScene`, and composites `base.rgb * (1.0 − over.a) + over.rgb` into `writeBuffer` (no straight-alpha `mix`, no `RenderPass` with `clearDepth`), so sleeves show no dark edge halo.
- **Half-res GTAO with transparent-FX exclusion:** `GuardedGtaoPass` overrides `setSize` to halve `(width, height)` after `EffectComposer.addPass`/`setSize` (the composer is sized in logical CSS pixels with `setPixelRatio` first, never squaring `devicePixelRatio`), and overrides `render` to hide, then restore in `finally`, `Sky`, FP `'shadow-only'` Neo, and every visible mesh whose material has `transparent` or `depthWrite === false` (FX, light pools; `collectGtaoExcludedObjects`). It is disabled by NF-01 stage 1.
- **Composer format gating:** `selectComposerTargetFormat` picks `HalfFloatType` only when `EXT_color_buffer_float` or `EXT_color_buffer_half_float` exists (else `UnsignedByteType`), and `samples = 4` only when `maxSamples >= 4` and the type is `UnsignedByteType` or `EXT_color_buffer_float` is present (else `0`). `renderer.toneMapping` stays `ACESFilmicToneMapping`; offscreen targets compile with `NoToneMapping` in linear space and `OutputPass` applies ACES + sRGB once.
- **Dual-cached sky-only IBL with explicit per-material `envMap`:** `nightEnvRT` / `dayEnvRT` are baked once at startup (`PMREMGenerator.fromScene`, `showSunDisc = 0` to avoid mipmap fireflies) and never rebaked in the loop (NF-03). Because Three.js `0.186.1` ignores `material.envMapIntensity` when `material.envMap === null`, glass curtain walls (`1.35 × envInt`), asphalt (`lerp(0.22, 1.25, wetness) × envInt`), and sunglasses (`1.8 × envInt`) receive the active texture explicitly; other materials inherit `scene.environment` at `scene.environmentIntensity`.
- **Night horizon continuity:** `scene.background` always equals `scene.fog.color` (`0x0a140c ↔ 0x9ab8cc`) and `Sky` is hidden at `dayBlend <= 0.01`, preserving exact Phase 1–2 nocturnal silhouettes at startup.
- **Neo shadow-only material isolation:** `setRenderMode('shadow-only')` sets `colorWrite = false` and `depthWrite = false` on Neo's dedicated materials only while `castShadow` stays `true`; civilian preset materials are never mutated.
- **Zero-404 `.glb` discovery:** assets are discovered at build/dev time (`virtual:character-models`), never probed with runtime `fetch`; missing roles produce no request, warning, or console error, and loader failures are reported (not swallowed) via `pack.errors` + `console.warn`.
- **Layout determinism:** `generateCityLayout(rng)` still runs first on `mulberry32(CITY.seed)`, so `city.boxes` are identical to Phase 1–2 regardless of the added textures/civilians.
- **Hit-stop freeze (Phase 2.1 scope):** `worldDt`/`rigDt` are `0` during pause and the `60 ms` hit-stop, freezing atmosphere rain, Neo pose, civilians, projectiles, and player sim, while camera pose easing and shake/punch decay continue in real time.

## Decisions

- **WebGL2 only:** WebGPU would duplicate custom shaders.
- **Own AABB grid collision:** avoids Rapier WASM until ragdolls.
- **Following shadow camera (200 m, 2048):** trades distant shadows for NF-01 frame budget.
- **Headless gameplay & layout tests:** `player`, `combat`, `projectiles`, `collision`, `loop`, `timescale`, `input`, `fx`, and `city-layout` run in Vitest (`vitest run src`) without WebGL or DOM canvas, keeping `pnpm check` fast.
- **Browser smoke tests:** `e2e/smoke.spec.ts` runs Playwright Chromium (SwiftShader WebGL2) against the built `dist/` bundle (`vite preview`) via `pnpm test:e2e` and `pnpm prerelease`, verifying WebGL2 boot (zero `pageerror` / `console.error`, zero external network requests), the no-WebGL2 fallback, and the Pointer Lock refusal message.
- **Wall-jump priority & flight exit consumption:** wall-jump wins in `wallrun` and clears double-tap history; double-tap flight exit consumes `jump`.
- **Post-ease bank clamp:** clamping `roll` after damping toward unclamped `yawRate * bankGain` keeps bank angle independent of render FPS.
- **Flying-only wall velocity projection & persistent `boomArmed`:** prevents wall-pinned sonic booms and relaunch double-booms without altering `air→wallrun` approaches.
- **Travelling directional boom cone:** `boom` carries unit `dir`, and `fx.update` positions the cone ahead of the interpolated `eyePos`.
- **Fail-fast startup:** missing required DOM elements or 2D canvas contexts throw immediately at startup.
- **Phase 2 D-01 — Flat `src/` layout & extend existing owners:** keeps ADR 0001's flat `src/` layout (`src/combat.ts`, `src/projectiles.ts`, `src/projectile-fx.ts`, `src/rig.ts`, `src/audio.ts`), reuses `src/timescale.ts`, and extends `src/hud.ts` and `src/fx.ts`.
- **Phase 2 D-02 — Overlay render pass with `clearDepth()` for first-person rig:** renders `FirstPersonRig` in a dedicated overlay `Scene` + `PerspectiveCamera` after `renderer.clearDepth()`, preventing wall-run and kick clipping at a cost of ~4–6 extra draw calls and dedicated rig lights.
- **Phase 2 D-03 — Combat & `E` Stop Bullets in all movement modes:** allows punch, kick, guard/parry, and `E` bullet stopping across `ground`, `air`, `wallrun`, and `flying`; `E` requires active Bullet Time, shares existing Focus drain, and drops frozen bullets under gravity on `E` release or Focus depletion.
- **Phase 2 D-04 — Street dummy at `(0, 0, -8)` + `T` burst + shared Parry + regenerating chip Health:** places a spring-mounted street dummy at `(0, 0, -8)` firing a 3-round burst on `T` until Phase 3 Agents replace it; shares the `180 ms` Perfect Parry contract across bullets and melee hits with `0.1` unblocked / `0.02` guarded / `0` parried chip damage regenerating to `1.0` after `3 s`.
- **Phase 2.1 D-01 — Sequence after Phase 2:** Phase 2.1 is built on the real post-Phase-2 `CombatState`, `strikeEnvelope`, `FirstPersonRig`, and `World` seams rather than Phase 1 placeholders. *Tradeoff:* realism work waits for combat to exist.
- **Phase 2.1 D-02 — `V` toggles FP/TP; `C` stays Flight Descend:** preserves Phase 1 flight muscle memory and avoids Chrome's `Ctrl+W` hazard (rejected: `C` camera + `X` descend).
- **Phase 2.1 D-03 — Zero-404 `.glb` auto-discovery via a Vite virtual module:** a ~15-line `virtual:character-models` plugin in `vite.config.ts` exposes raw `public/models` filenames; all role filtering lives in type-checked `src/characters/asset-loader.ts`. *Tradeoff:* a dropped-in `.glb` needs no config and never 404s, and `vite.config.ts` stays outside `tsconfig.json` (its Vite types reference `@types/node`, which is not added). Rejected: manual `manifest.json`, runtime `fetch` probing.
- **Phase 2.1 D-04 — Preserve startup defaults:** boot in **FP + Night + Rain + Matrix Green**; `V`, `N`, `R`, `G` toggle live. Keeps the Matrix opening mood and Phase 1–2 fog silhouettes (rejected: TP + Day + Dry + Natural).
- **Phase 2.1 D-05 — Shared pure `raycastWorld` in `src/collision.ts`:** one padded slab raycast for camera and projectiles, with zero new dependencies and fast headless tests; deletes the duplicate ray-AABB code in `src/projectiles.ts`. *Tradeoff:* the intentional on-face outward edge-case delta (R-13). Rapier WASM is deferred to Phase 3 ragdolls.
- **Phase 2.1 D-06 — Flat `src/` plus cohesive `src/characters/`:** new `src/camera.ts` and `src/postprocessing.ts` sit beside existing modules and five character modules group under `src/characters/`; no Phase 1–2 file churn (rejected: reorganizing into `player/`, `world/`, `characters/`, `shaders/`). See [ADR 0002](../adr/0002-realism-rendering-and-characters.md).

## Known limits

Whole-frame draw-call count is displayed in dev stats rather than asserted in unit tests; only building `InstancedMesh` count (≤ 3) and projectile pool size (`48`) are asserted automatically. Automated browser smoke tests (`e2e/smoke.spec.ts`) verify WebGL2 boot, zero external requests, no-WebGL2 fallback, and Pointer Lock refusal UI (all with an empty `public/models/`), while visual fidelity (Phase 2.1 camera feel, MSAA edge halo, day/night reflections, civilian reactions, drop-in `.glb` rendering), real Pointer Lock gameplay, audio playback, and the 60 s NF-01 FPS median require manual browser verification on target hardware.
