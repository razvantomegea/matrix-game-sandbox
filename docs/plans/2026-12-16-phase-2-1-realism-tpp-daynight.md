# Phase 2.1: Third-Person Camera, Realistic Humans & Civilians, Day/Night IBL, and Photorealistic Post-Processing

Level: L3 (architectural) · Status: **DRAFT** (unblocked after Phase 2; awaiting L3 plan review & engineer acceptance) · Revision: 1 · Date: 2026-12-17
Baseline: branch `main`, commit `b557742` (`chore(plans): remove completed Phase 2 plan`), plus newly drafted [ADR 0002](../adr/0002-realism-rendering-and-characters.md)
Durable doc target: [docs/specs/matrix-sandbox.md](../specs/matrix-sandbox.md) · ADRs: [ADR 0001](../adr/0001-architecture.md), [ADR 0002](../adr/0002-realism-rendering-and-characters.md)

---

# Part A — Why

## 1. Outcome, scope, and risks

### Problem & Goal
After Phase 2 (`b557742`) delivered first-person Wing Chun combat, bullet stopping, and procedural Web Audio, the player is still locked to first-person view in a permanently nocturnal, rainy, single-albedo city with no visible full-body Neo mesh or street population. When the player presses `V`, `N`, `R`, or `G` while Pointer Lock is active, Phase 2.1 transitions smoothly between First-Person and collision-aware Third-Person framing around an articulated PBR Neo rig (with spring-damper trenchcoat tails and optional zero-404 local `.glb` drop-ins), populates sidewalks with 20 reactive NYC civilians exposing a Phase 3 Agent takeover hook, switches live between Nocturnal and physical-`Sky` Daytime NYC (with cached `PMREMGenerator` IBL reflections and Wet/Dry asphalt), and renders through an MSAA-safe `EffectComposer` pipeline (`GTAOPass`, `UnrealBloomPass`, `OutputPass`, and Matrix Green / Natural color grading) within the NF-01 frame budget.

### Requirements (continuing after Phase 2's R-12–R-15)
- **R-16 First-Person / Third-Person Camera (`V` key):**
  - Non-repeat `KeyV` toggles target camera view `'fp' ↔ 'tp'`, easing `blend` (`0 → 1` or `1 → 0`) exponentially (`CAMERA.transitionEase = 10`).
  - Representative input → output: pressing `KeyV` (`repeat: false`) at `pos = (0, 0, 0)`, `yaw = 0`, `pitch = 0` on foot transitions camera position from FP eye `(0, 1.7, 0)` to TP over-the-shoulder `(0.42, 1.78, 3.2)` looking forward along `(0, 1.52, -16)`; during supersonic flight (`speed = 220 m/s`), shoulder offset centers toward `0`, pull-back widens to `4.6 m`, FOV boosts by `+6°` over `state.fov`, and camera roll preserves `state.roll`.
  - Swept-sphere world collision (`raycastWorld` with `padding = CAMERA.tpCollisionRadius = 0.22 m`) prevents the TP camera from clipping inside any building `Box` or below `y = 0.22 m`, pulling in rapidly (`CAMERA.tpPullInEase = 28`) on obstruction and recovering smoothly (`CAMERA.tpRecoverEase = 8`) when clear.
  - When `blend < 0.35` (FP / early blend), `FirstPersonRig` renders in the overlay pass and Neo's full-body actor runs in `'shadow-only'` mode (casting directional light shadows onto the street without writing color, depth, or GTAO normals into the main camera). When `blend >= 0.35` (TP), `FirstPersonRig` is hidden and Neo's full animated body + coat render in `'visible'` mode.
- **R-17 Realistic Human Character System & Drop-in `.glb` Loader:**
  - Shared `MeshPhysicalMaterial` library (`src/characters/materials.ts`) using deterministic trilinear-mipmapped `DataTexture` normal and roughness maps: micro-pore skin (`sheenColor`, `sheenRoughness: 0.65`, `roughness: 0.58`, `ior: 1.42`, no plastic shine), matte woven wool/suit fabric (`roughness: 0.78`), polished boot/glove leather (`clearcoat: 0.28`), and `clearcoat: 1.0` reflective dark sunglasses (`roughness: 0.06`, `envMapIntensity: 1.8`) reflecting `scene.environment`. Neo owns dedicated material instances so `'shadow-only'` toggling never mutates civilian materials.
  - Articulated procedural humanoid rig (`src/characters/human-rig.ts`) with anatomical proportions (hips, spine, chest, neck, head/jaw/hair, shoulders/arms/forearms/hands, thighs/calves/shoes, shirt collar/lapels/tie, sunglasses) and 3-panel spring-damper trenchcoat tails (`stepCoatPhysics`) reacting to horizontal speed, vertical jump/fall velocity, kick rotation impulse, and supersonic wind flutter without inverting through the legs (`pitch >= 0.04 rad`).
  - Full-body procedural pose solver (`updateHumanoidActor`) driven by movement + `CombatState`: idle breathing, stride cycle with counter-arm swing, wall-run body tilt, guard stance, open-palm bullet stop, 4-hit Wing Chun strikes, high kick with torso counter-lean, horizontal supersonic flight posture, and Bullet Time backward/strafe dodge lean.
  - Representative input → output: dropping `public/models/neo.glb` with Mixamo bones (`mixamorigHips`, `mixamorigSpine`, etc.) causes `virtual:character-models` (`vite.config.ts`) to list `'neo'`, `loadCharacterAssets` loads `/models/neo.glb` via `GLTFLoader`, upgrades its meshes with shadow flags + `envMapIntensity`, and binds either embedded `AnimationClip`s (`AnimationMixer`) or procedural Mixamo bone poses; when `public/models/` is absent or empty, `availableCharacterModels` is `[]` and **zero** HTTP requests or 404 console errors occur.
- **R-18 Reactive NYC Civilians & Phase 3 Agent Seam:**
  - Populate nearby sidewalks around the player with `CIVILIAN.count = 20` (within 15–25) varied NYC civilians (business suits, wool overcoats, casual jackets, varied skin/hair palettes, heights `1.66..1.88 m`, walk speeds `1.15..1.75 m/s`) patrolling block perimeter sidewalks (`±2.2 m` outside block lot bounds) and recycled onto nearby sidewalk segments when outside `CIVILIAN.activeRadius = 95 m`. Every step resolves building collisions (`resolveCollisions(world, civ.pos, CIVILIAN.radius)`) so civilians never clip inside buildings.
  - Representative input → output: emitting `GameEvent` `{ type: 'launch', pos, strength: 1 }` transitions civilians within `45 m` to `'look_up'` for `2.2 s` (halting walk and pitching head up); emitting `'impact'`, `'boom'`, dummy gunfire, or player melee swings within `55 m` transitions nearby civilians to `'flee'` for `4.5 s` at `4.8 m/s` away from the hazard origin.
  - `claimNearestCivilian(system, pos, maxRadius?)` claims the closest active unclaimed civilian within `maxRadius`, transitions its slot to `'claimed'`, hides its civilian mesh, and returns `{ id, index, pos, yaw, height }` for Phase 3 Agent morphing (or `null` when none qualifies).
- **R-19 Day / Night (`N`) & Rain / Wetness (`R`) + Live IBL:**
  - Non-repeat `KeyN` toggles target time-of-day `'night' ↔ 'day'`, smoothly easing `dayBlend` (`0 ↔ 1`, `ATMOSPHERE.dayTransitionEase = 2.2`) across Nocturnal NYC (default `dayBlend = 0`: dark overcast sky, `FogExp2(0x0a140c, 0.0045)`, cool moon directional light `0xb2ffd6` at intensity `1.85`, lit office windows, active streetlamp heads + ground light pools) and Daytime NYC (`dayBlend = 1`: physical Preetham `Sky` shader with `38°` sun elevation, warm directional sunlight `0xfff4e0` at intensity `3.4`, midday haze `FogExp2(0x9ab8cc, 0.00085)`, streetlamps and ground pools off, window emissive intensity scaled down to `0.06×`).
  - Dual sky-only `PMREMGenerator` environment maps (`nightEnvRT`, `dayEnvRT`, baked with `showSunDisc = 0`) assign `scene.environment` across the `dayBlend = 0.5` midpoint and smoothly interpolate `scene.environmentIntensity` (`0.55` night → `1.15` day) so glass towers, puddles, and sunglasses reflect the active sky without runtime stalls.
  - Non-repeat `KeyR` toggles target weather `'rain' ↔ 'dry'`, easing `wetness` (`1 ↔ 0`, `ATMOSPHERE.wetTransitionEase = 1.8`): fades and hides rain `LineSegments` when dry and updates street/rooftop PBR material wetness (`groundMat.roughness` `0.42` glossy puddles when wet → `0.92` matte asphalt when dry; `envMapIntensity` `1.25 → 0.25`).
- **R-20 Paired PBR City Maps & Photorealistic Post-Processing (`G` key):**
  - Upgrade `src/city.ts` procedural textures to paired **Albedo + Normal + Roughness** maps for all three building archetypes (0: glass curtain wall, 1: fluted art-deco concrete, 2: masonry brick) and cracked street asphalt while preserving `buildingMeshCount <= 3`.
  - Replace direct `renderer.render` calls with `src/postprocessing.ts` (`EffectComposer` over a `HalfFloatType` `WebGLRenderTarget`, using `samples = 4` when `maxSamples >= 4` and float color buffers are supported):
    1. `RenderPass(scene, camera)` (single 2048 shadow map update per frame via `renderer.shadowMap.autoUpdate = false` + `needsUpdate = true`).
    2. Guarded half-resolution `GTAOPass` (temporarily hiding `Sky` and FP `'shadow-only'` Neo during the normal/depth prepass; auto-disabled if rolling median FPS `< 55` after warmup).
    3. `OverlayCompositePass` (when `showFirstPersonRig` is true, renders `FirstPersonRig` into a transparent target and alpha-composites over `readBuffer` into `writeBuffer` before bloom and tone mapping).
    4. `UnrealBloomPass` (`strength = 0.28`, `radius = 0.35`, `threshold = 0.92`) so only high-luminance highlights (sun glints, parry sparks, muzzle flashes, lit windows, streetlamps) bloom without washing out daytime.
    5. `OutputPass` (`ACESFilmicToneMapping` + sRGB transfer).
    6. `ShaderPass(MatrixGradingShader)` with subtle optical vignette and non-repeat `KeyG` toggle easing `gradeBlend` (`1 ↔ 0`) between **Cinematic Matrix Green LUT** (default `1`, day/night-aware emerald shadows & jade midtones preserving highlight clarity) and **Natural Photorealistic Color** (`0`).
  - Update `index.html` `#controls` list (`H` panel) with `V` (Camera FP/TP), `N` (Day/Night), `R` (Rain/Dry), and `G` (Matrix/Natural Color).

### Preserve
- Phase 1 movement, flight, wall-run, supersonic boom, dive-bomb, and Bullet Time (`src/player.ts`, `src/timescale.ts`), keeping `KeyC` = Flight Descend (`D-02`).
- Phase 2 Wing Chun combo, kick, `180 ms` Perfect Parry, `60 ms` hit-stop gate, `E` bullet stopping, pooled 48-slot projectiles, `FirstPersonRig`, street dummy + `T` burst, and procedural Web Audio (`src/combat.ts`, `src/projectiles.ts`, `src/rig.ts`, `src/audio.ts`).
- Startup defaults: **FP (`blend = 0`) + Night (`dayBlend = 0`) + Rain (`wetness = 1`) + Matrix Green (`gradeBlend = 1`)** (`D-04`).
- `e2e/smoke.spec.ts` guarantees: WebGL2 boot, zero `pageerror`, zero `console.error`, zero external network requests, no-WebGL2 fallback, and Pointer Lock refusal UI.
- Check commands: `pnpm check` and `pnpm prerelease`.

### Non-goals
- No external CDN requests and no copyrighted `.glb` assets committed to git.
- No Phase 3 Agent AI combat state machine or morph shader VFX (only the `claimNearestCivilian` takeover seam and shared humanoid rig).
- No WebGPU/TSL renderer port (WebGL2 only per ADR 0001).

### Constraints (measurable scenarios)
- **NF-01 (Frame budget & two-stage graceful degradation):**
  - *Normal load:* Chrome stable, 1920×1080, Intel Iris Xe class GPU, 20 active civilians + Neo + `EffectComposer` in both Day and Night modes over 60 s of flight and combat → rolling 60 s median **≥ 55 FPS** (target 60 FPS), **≤ 3** building `InstancedMesh`es, and **≤ 48** pooled projectiles.
  - *Degraded load:* Rolling median FPS `< 55` once `statsClockSec >= 5` and `frameSamples.length >= 120` → `evaluatePerformanceFallback` triggers Stage 1 (`gtaoPass.enabled = false`, trading contact-shadow AO for fill-rate while preserving bloom, ACES tone mapping, and grading); if median FPS remains `< 55` after an additional `5 s` cooldown, Stage 2 sets `rainScale = 0.5` (halving active rain segments from `10000` to `5000`).
- **NF-02 (Zero-404 & network isolation):**
  - *Condition:* Production bundle (`pnpm build && pnpm test:e2e`) with empty or absent `public/models/` directory → **0** external HTTP requests, **0** local 404 requests, **0** `console.error`, and **0** `pageerror`.
- **NF-03 (Zero-hitch Day/Night reflection swap):**
  - *Condition:* Pressing `KeyN` during active unpaused gameplay → switches between pre-baked `PMREMGenerator` render targets (`nightEnvRT` / `dayEnvRT`) with **0** synchronous `PMREMGenerator.fromScene` calls inside the animation loop.

### Risks and rollout
- Local client-only SPA with zero database, auth, or network migrations; git revert restores baseline cleanly.
- **MSAA `invalidateFramebuffer` hazard in Three.js `0.186.1`:** `WebGLTextures.updateMultisampleRenderTarget` invalidates the multisampled color attachment after each `renderer.render()`. Mitigated by `OverlayCompositePass` rendering `FirstPersonRig` into its own transparent target and compositing in a single pass rather than drawing twice into `readBuffer` (ADR 0002).
- **Duplicate shadow pass in `GTAOPass`:** `GTAOPass._renderOverride` calls `renderer.render(scene, camera)` with `MeshNormalMaterial`, which would re-render the 2048×2048 shadow map if `shadowMap.autoUpdate` remained `true`. Mitigated by setting `renderer.shadowMap.autoUpdate = false` and setting `renderer.shadowMap.needsUpdate = true` once per frame before `postProcessor.render()`.
- **Software WebGL2 float-MSAA limits (Playwright SwiftShader):** Multisampled `HalfFloatType` FBOs require `EXT_color_buffer_float` or `EXT_color_buffer_half_float`. Mitigated by gating `samples = 4` on `maxSamples >= 4` and float color-buffer extension presence, falling back to `samples = 0` cleanly.

---

## 2. Before → after

### Representative trace
User is locked in at spawn `pos = (0, 0, 0)`, `yaw = 0`, `pitch = 0`, presses `KeyV` (TP camera), `KeyN` (Daytime), `LMB` (Wing Chun punch #1), then double-taps `Space` + holds `Shift` to fly at `220 m/s` past a downtown building box `[-28, -12] × [0, 120] × [-48, -32]`.

- **Before (observed at `b557742`):**
  1. `src/input.ts#onKeyDown` matches only `Space`, `KeyQ`/`CapsLock`, `KeyH`, `KeyF`, and `KeyT`; `KeyV`, `KeyN`, `KeyR`, and `KeyG` are added to `held` and ignored.
  2. `src/main.ts#frame` computes `eyePos = (interpolatedPos.x, interpolatedPos.y + 1.7 + bob, interpolatedPos.z)`, sets `camera.position = eyePos + shake + punch`, updates `src/atmosphere.ts#update` (fixed night `FogExp2(0x0a140c, 0.0045)`, `moonLight` intensity `1.85`, 10,000 green rain streaks, `scene.environment === null`), and calls `renderer.render(scene, camera)` followed by `src/rig.ts#render` (`clearDepth()` + floating sleeves).
  3. Outcome: Camera cannot leave first-person eye position; Neo has no full-body mesh or street shadow; sidewalks are empty (`0` civilians); buildings lack normal maps and sky IBL reflections; daytime, dry weather, GTAO contact shadows, bloom, and natural color mode do not exist.

- **After:**
  1. `src/input.ts#onKeyDown` fires `onToggleCamera()` on non-repeat `KeyV` and `onToggleDayNight()` on non-repeat `KeyN` (`C-03`).
  2. `src/camera.ts#toggleCameraMode` sets `cameraRig.targetMode = 'tp'`; on each frame `computeCameraFrame(cameraRig, frameInput, world, dt)` (`C-04`) damps `blend` toward `1`, computes `pivot = (0, 1.52, 0)` and desired over-the-shoulder position `(0.42, 1.78, 3.2)`, runs `src/collision.ts#raycastWorld(world, pivot, desiredPos, 0.22)` (`C-02`), and once `blend >= 0.35` flips `showFirstPersonRig = false` and `neoRenderMode = 'visible'`. During `220 m/s` supersonic flight, shoulder offset centers to `0`, pull-back widens toward `4.6 m`, and FOV eases to `106°`.
  3. `src/atmosphere.ts#toggleDayNight` sets `atmoState.targetDay = 1`; `atmosphere.update(state.pos, worldDt, dt)` (`C-08`) eases `dayBlend` toward `1`, updates `Sky` uniforms and directional sun position (`38°` elevation), switches `scene.environment` from `nightEnvRT.texture` to `dayEnvRT.texture` at `dayBlend >= 0.5`, and passes `{ dayBlend, wetness }` to `src/city.ts#setEnvironmentState`, turning streetlamps off and dimming office window emissives while paired Albedo/Normal/Roughness facades reflect the daytime sky.
  4. On `LMB` swing and `launch`, `src/main.ts` notifies `src/characters/civilians.ts#notifyCivilianHazard` (`C-07`): civilians within `55 m` of combat flee at `4.8 m/s` around building AABBs; civilians within `45 m` of `launch` stop and look up for `2.2 s`. Simultaneously, `src/characters/human-rig.ts#updateHumanoidActor` (`C-06`) drives Neo's Wing Chun punch #1 torso/arm snap on foot, then transitions Neo into horizontal flight posture while `stepCoatPhysics` trails and flutters the 3 trenchcoat panels.
  5. `src/main.ts#frame` marks `renderer.shadowMap.needsUpdate = true`, calls `renderer.info.reset()`, and invokes `src/postprocessing.ts#render(dt)` (`C-09`), running `RenderPass` → guarded half-res `GTAOPass` → `OverlayCompositePass` (skipped because `showFirstPersonRig === false`) → `UnrealBloomPass` → `OutputPass` → `MatrixGradingShader`.

### Failure paths
- **TP camera obstruction against building wall or street:** Player backs up to `z = -31.6` facing `-Z` with building face at `z = -32` or pitches camera up toward street level (`y = 0`). `raycastWorld(world, pivot, desiredTpPos, 0.22)` returns hit fraction `t < 1` against the `0.22 m`-expanded building box or ground plane `y = 0.22`. `computeCameraFrame` damps `currentDistance` inward with `CAMERA.tpPullInEase = 28` (and hard-clamps `currentDistance <= hitDist`), keeping the camera outside all building geometry and `>= 0.22 m` above the street.
- **Missing or invalid `.glb` character file:**
  - *Missing (`public/models/` absent or role `.glb` not present):* `virtual:character-models` omits the role; `loadCharacterAssets` skips `GLTFLoader` for that role (`0` HTTP requests, `0` console errors) and `createHumanoidActor` builds the procedural `MeshPhysicalMaterial` rig.
  - *Corrupt `.glb` dropped into `public/models/`:* `GLTFLoader.loadAsync` rejects; `loadCharacterAssets` catches the error at the loader boundary, records `{ role, message }` in `pack.errors` (no silent swallow), and leaves `pack.models[role] = undefined` so `createHumanoidActor` falls back cleanly to the procedural rig without crashing startup.
- **Integrated/software GPU pressure or missing float-MSAA extension:** If `EXT_color_buffer_float` and `EXT_color_buffer_half_float` are unavailable, `createPostProcessor` creates `HalfFloatType` render targets with `samples = 0` (zero GL errors). If rolling median FPS drops below `55` after `5 s` and `120` unpaused samples, `evaluatePerformanceFallback` disables `GTAOPass` first, and after another `5 s` cooldown below `55 FPS` sets `rainScale = 0.5`.

### Behavioral homes & test seams (`DEEP-MODULES.md`)
- **Camera & world raycast:** `src/camera.ts` (`computeCameraFrame`, `toggleCameraMode`) over `src/collision.ts` (`raycastWorld`).
  - *Seam (`src/collision.test.ts`, `src/camera.test.ts`):* Pure headless functions over `World` and `CameraRigState`. Catches AABB/ground raycast hits, padding clearance, FP↔TP blend thresholds (`showFirstPersonRig`, `neoRenderMode`), wall pull-in clamping, and supersonic framing; misses WebGL projection visual feel.
- **Characters & civilians:** `src/characters/` (`materials.ts`, `human-rig.ts`, `asset-loader.ts`, `civilians.ts`).
  - *Seam (`src/characters/characters.test.ts`):* Pure `stepCoatPhysics`, `resolveMixamoBoneMap`, `hasCharacterModel`, `createCivilianSystem`, `notifyCivilianHazard`, `updateCivilians`, and `claimNearestCivilian`, plus headless Three.js `Object3D`/`DataTexture` construction for `createHumanoidActor` and `createCharacterMaterialLibrary`. Catches coat inversion bounds, Mixamo bone resolution, zero-404 manifest gating, civilian AABB collision safety, panic/look-up transitions, and Phase 3 takeover idempotency; misses browser `.glb` binary decoding and visual shading aesthetics.
- **Atmosphere & PBR city:** `src/atmosphere.ts` (`stepAtmosphereState`, `createAtmosphere`) + `src/city.ts` (`buildCity`, `setEnvironmentState`).
  - *Seam (`src/city.test.ts`, `src/atmosphere.test.ts`):* Headless `buildCity(fakeCanvasFactory)` and pure `stepAtmosphereState`. Catches `buildingMeshCount <= 3`, paired `map`/`normalMap`/`roughnessMap` assignment, `2D` canvas failure throw, day/night & wetness easing, window/lamp dimming, and asphalt roughness transitions; misses live GPU `Sky` shader and `PMREMGenerator` visual output.
- **Post-processing:** `src/postprocessing.ts` (`stepPostProcessingState`, `evaluatePerformanceFallback`, `createPostProcessor`).
  - *Seam (`src/postprocessing.test.ts` + `e2e/smoke.spec.ts`):* Unit tests on pure grading/fallback state + Playwright Chromium WebGL2 full-pipeline boot test (`pnpm prerelease`). Catches `KeyG` LUT blend, two-stage `< 55 FPS` fallback hysteresis, shader compilation errors, WebGL framebuffer errors, console/page errors, and zero external/404 network requests; misses subjective 1080p Iris Xe frame-rate measurement (covered by manual NF-01 playtest).

---

## 3. Decisions

- **D-01 (Q1) — Sequence Phase 2.1 after Phase 2 implementation**
  - Alternatives: Plan against Phase 1 placeholders vs. implement Phase 2 first.
  - Choice: Finalize Phase 2.1 against post-Phase-2 baseline `b557742`.
  - Rationale & tradeoff: Grounds exact `CombatState`, `FirstPersonRig`, and dummy gunfire seams without guesswork. Affects `R-16`–`R-20`, `S-01`–`S-10`. Provenance: User-confirmed (2026-12-16).
- **D-02 (Q2) — Bind FP/TP Camera Toggle to `V`, preserve `C` for Flight Descend**
  - Alternatives: `KeyV` camera toggle (`KeyC` descend) vs. `KeyC` camera toggle (`KeyX` descend).
  - Choice: Non-repeat `KeyV` toggles FP/TP; `KeyC` remains Flight Descend.
  - Rationale & tradeoff: Preserves Phase 1 flight muscle memory and avoids Chrome's `Ctrl+W` hazard. Affects `R-16`, `C-03`, `S-01`, `S-09`, `S-10`. Provenance: User-confirmed (2026-12-16).
- **D-03 (Q5) — Zero-404 `.glb` auto-discovery via Vite virtual module**
  - Alternatives: Vite virtual module (`virtual:character-models`) scanning `public/models/*.glb` vs. manual `manifest.json` vs. runtime `fetch` probing.
  - Choice: Build/dev-time Vite plugin in `vite.config.ts` exporting present `public/models/*.glb` role names via `virtual:character-models`.
  - Rationale & tradeoff: Zero config for dropped-in `.glb` files and zero 404 console errors in `e2e/smoke.spec.ts`; adds ~30 lines in `vite.config.ts`. Affects `R-17`, `NF-02`, `C-05`, `S-03`. Provenance: User-confirmed (2026-12-16).
- **D-04 (Q6) — Preserve Phase 1 startup defaults**
  - Alternatives: Start in FP + Night + Rain + Matrix Green vs. TP + Day + Dry + Natural.
  - Choice: Boot in **FP + Night + Rain + Matrix Green**; `V`, `N`, `R`, and `G` toggle live.
  - Rationale & tradeoff: Preserves the iconic Matrix opening mood and Phase 1–2 behavior while making every realism mode one keypress away. Affects `R-16`, `R-19`, `R-20`, `C-04`, `C-08`, `C-09`. Provenance: User-confirmed (2026-12-16).
- **D-05 (Q3) — Pure AABB swept-sphere/raycast in `src/collision.ts` for TP camera collision**
  - Alternatives: Extend `src/collision.ts` with `raycastWorld` against padded building AABBs + ground plane vs. add `@dimforge/rapier3d-compat` WASM now.
  - Choice: Extend `src/collision.ts` with pure grid-accelerated `raycastWorld(world, origin, target, padding)`.
  - Rationale & tradeoff: Zero new dependencies, fast headless Vitest tests, consistent with ADR 0001 and `src/projectiles.ts`; defers Rapier WASM until Phase 3 ragdolls. Affects `R-16`, `C-02`, `C-04`, `S-01`, `S-02`, [ADR 0002](../adr/0002-realism-rendering-and-characters.md). Provenance: User-confirmed (2026-12-17).
- **D-06 (Q4) — Keep flat `src/` layout + `src/characters/` subfolder**
  - Alternatives: Keep flat `src/` (`src/camera.ts`, `src/postprocessing.ts`, extend `atmosphere`/`city`/`collision`/`hud`/`input`) + `src/characters/` (`materials.ts`, `human-rig.ts`, `asset-loader.ts`, `civilians.ts`) vs. move all files into `src/player/`, `src/world/`, `src/characters/`, `src/shaders/`.
  - Choice: Keep flat `src/` + `src/characters/`.
  - Rationale & tradeoff: Honors ADR 0001 and Phase 2 D-01 with zero import churn across existing Phase 1–2 modules and tests while keeping the four character modules cohesive. Affects `C-01`–`C-09`, `S-01`–`S-09`, [ADR 0002](../adr/0002-realism-rendering-and-characters.md). Provenance: User-confirmed (2026-12-17).

### OPEN QUESTIONS
None.

---

## 4. Contracts

### C-01 — Gameplay & visual tuning (`src/config.ts`)
Extend `CAMERA` and append `CIVILIAN`, `ATMOSPHERE`, and `POST`:

```ts
export const CAMERA = {
  fov: 75,
  superFov: 100,
  fovEase: 8,
  superFovEase: 6,
  tpDistance: 3.2,
  tpSuperDistance: 4.6,
  tpShoulderOffset: 0.42,
  tpPivotHeight: 1.52,
  tpLookDistance: 18,
  tpCollisionRadius: 0.22,
  transitionEase: 10,
  tpPullInEase: 28,
  tpRecoverEase: 8,
  tpSuperFovBoost: 6,
  fpHideThreshold: 0.35,
} as const;

export const CIVILIAN = {
  count: 20,
  radius: 0.36,
  walkSpeedMin: 1.15,
  walkSpeedMax: 1.75,
  fleeSpeed: 4.8,
  activeRadius: 95,
  spawnMinRadius: 18,
  lookUpRadius: 45,
  panicRadius: 55,
  lookUpSec: 2.2,
  fleeSec: 4.5,
} as const;

export const ATMOSPHERE = {
  dayTransitionEase: 2.2,
  wetTransitionEase: 1.8,
  sunElevationDeg: 38,
  sunAzimuthDeg: 145,
  dayFogColor: 0x9ab8cc,
  dayFogDensity: 0.00085,
  nightEnvIntensity: 0.55,
  dayEnvIntensity: 1.15,
} as const;

export const POST = {
  bloomStrength: 0.28,
  bloomRadius: 0.35,
  bloomThreshold: 0.92,
  gradeEase: 4,
  vignetteIntensity: 0.22,
  fpsFallbackThreshold: 55,
  fpsWarmupSec: 5,
  fpsMinSamples: 120,
  fpsCooldownSec: 5,
} as const;
```

### C-02 — Padded world raycast / swept-sphere query (`src/collision.ts`)
```ts
export interface RaycastHit {
  t: number;
  point: Vector3;
  normal: Vector3;
}

export function raycastWorld(
  w: World,
  origin: Vector3,
  target: Vector3,
  padding = 0,
): RaycastHit | null;
```
- **Rules & invariants:**
  - `padding` clamps to `>= 0`. Tests segment `P(t) = origin + (target - origin) * t` for `t in [0, 1]`.
  - Ground plane lies at `y = padding`: if `origin.y <= padding` and `target.y < origin.y`, returns `t = 0` with `normal = (0, 1, 0)`; otherwise if `origin.y > padding` and `target.y < padding`, ground hit `t = (padding - origin.y) / (target.y - origin.y)` with `normal = (0, 1, 0)`.
  - Traverses all `w.grid` cells overlapping `[min(origin.x, target.x) - padding, max(origin.x, target.x) + padding] × [min(origin.z, target.z) - padding, max(origin.z, target.z) + padding]` (deduplicating box indices).
  - Each `Box` expands to `[b.minX - padding, b.maxX + padding] × [0, b.height + padding] × [b.minZ - padding, b.maxZ + padding]`. If `origin` already lies strictly inside an expanded box, returns `t = 0`, `point = origin.clone()`, and outward axis normal of nearest face; else uses slab entry `tMin in [0, bestT)` with entry face normal.
  - Returns the smallest `t` hit across ground and boxes, or `null` if unobstructed.

### C-03 — Non-repeat realism & camera keybindings (`src/input.ts`)
Extend `InputOptions`:
```ts
export interface InputOptions {
  getMode: () => Mode;
  isLocked?: () => boolean;
  onToggleBulletTime?: () => void;
  onToggleHelp?: () => void;
  onToggleCamera?: () => void;
  onToggleDayNight?: () => void;
  onToggleRain?: () => void;
  onToggleColorGrade?: () => void;
}
```
- **Rules:** Inside `onKeyDown` (after `if (!isActive()) return;`, `held.add(e.code)`, and `if (e.repeat) return;`), dispatch:
  - `e.code === 'KeyV'` → `options.onToggleCamera?.()`
  - `e.code === 'KeyN'` → `options.onToggleDayNight?.()`
  - `e.code === 'KeyR'` → `options.onToggleRain?.()`
  - `e.code === 'KeyG'` → `options.onToggleColorGrade?.()`
- `KeyC` remains unchanged (`descend: held.has('KeyC')` in `consumeIntent()`).

### C-04 — First-Person / Third-Person camera rig (`src/camera.ts` `new`)
```ts
export type CameraViewMode = 'fp' | 'tp';
export type NeoRenderMode = 'shadow-only' | 'visible';

export interface CameraRigState {
  targetMode: CameraViewMode;
  blend: number;
  currentDistance: number;
}

export interface CameraFrameInput {
  interpolatedPos: Vector3;
  eyePos: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  baseFov: number;
  mode: Mode;
  speed: number;
  shakeOffset: Vector3;
  punchOffset: Vector3;
}

export interface CameraFramePose {
  position: Vector3;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  showFirstPersonRig: boolean;
  neoRenderMode: NeoRenderMode;
}

export function createCameraRigState(): CameraRigState;
export function toggleCameraMode(rig: CameraRigState): CameraViewMode;
export function computeCameraFrame(
  rig: CameraRigState,
  input: CameraFrameInput,
  world: World,
  dt: number,
): CameraFramePose;
```
- **State & invariants:**
  - Startup (`createCameraRigState`): `{ targetMode: 'fp', blend: 0, currentDistance: CAMERA.tpDistance }`.
  - `blend` damps toward `targetMode === 'tp' ? 1 : 0` with `CAMERA.transitionEase`, snapping to `0` or `1` within `1e-3`.
  - `superRatio = input.mode === 'flying' ? clamp((input.speed - FLIGHT.speed) / (FLIGHT.superSpeed - FLIGHT.speed), 0, 1) : 0`.
  - Desired TP distance `desiredDist = lerp(CAMERA.tpDistance, CAMERA.tpSuperDistance, superRatio)`; shoulder right offset `shoulder = CAMERA.tpShoulderOffset * (1 - superRatio * 0.85)`.
  - `pivot = (interpolatedPos.x, eyePos.y - (PLAYER.eyeHeight - CAMERA.tpPivotHeight), interpolatedPos.z)`.
  - Camera basis from `(input.yaw, input.pitch)`: `forward = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))`, `right = (cos(yaw), 0, -sin(yaw))`.
  - `desiredTpPos = pivot - forward * desiredDist + right * shoulder`.
  - Raycast `hit = raycastWorld(world, pivot, desiredTpPos, CAMERA.tpCollisionRadius)` against `segLen = pivot.distanceTo(desiredTpPos)`:
    - If `hit !== null`, `allowedDist = hit.t * segLen`, `rig.currentDistance = Math.min(allowedDist, MathUtils.damp(rig.currentDistance, allowedDist, CAMERA.tpPullInEase, dt))` (never exceeds `allowedDist` so camera never penetrates geometry).
    - Else `rig.currentDistance = MathUtils.damp(rig.currentDistance, desiredDist, CAMERA.tpRecoverEase, dt)`.
  - `collidedTpPos = pivot + normalize(desiredTpPos - pivot) * rig.currentDistance`.
  - Smoothstep weight `w = blend * blend * (3 - 2 * blend)`:
    - `basePos = lerpVectors(input.eyePos, collidedTpPos, w)`.
    - `position = basePos + shakeOffset + punchOffset` (in TP `w > 0`, clamp `position.y >= CAMERA.tpCollisionRadius * w + (1 - w) * (-Infinity)` i.e. when `w > 0.05`, `position.y = Math.max(position.y, MathUtils.lerp(input.eyePos.y, CAMERA.tpCollisionRadius, w))` when shake pushes downward near street).
    - Aim pitch/yaw in TP converges on `lookPoint = pivot + forward * CAMERA.tpLookDistance` so crosshair alignment matches `playerForward`!
    - `fov = input.baseFov + w * superRatio * CAMERA.tpSuperFovBoost`.
    - `showFirstPersonRig = rig.blend < CAMERA.fpHideThreshold`; `neoRenderMode = rig.blend < CAMERA.fpHideThreshold ? 'shadow-only' : 'visible'`.

### C-05 — Zero-404 `.glb` virtual module & loader (`vite.config.ts`, `src/vite-env.d.ts`, `src/characters/asset-loader.ts` `new`)
- **`vite.config.ts` plugin `characterModelsPlugin()`:**
  - Resolves `'virtual:character-models'` → `'\0virtual:character-models'`.
  - Scans `<root>/public/models` via `existsSync` + `readdirSync`: collects basenames without `.glb` matching `/^(neo|agent|civilian)\.glb$/`, sorted alphabetically, and returns `export const availableCharacterModels = ${JSON.stringify(roles)};`. Watches `public/models` in dev server (`configureServer`) to invalidate the virtual module on file drop/delete.
- **`src/vite-env.d.ts`:**
  ```ts
  declare module 'virtual:character-models' {
    export const availableCharacterModels: readonly string[];
  }
  ```
- **`src/characters/asset-loader.ts`:**
  ```ts
  export type CharacterRole = 'neo' | 'agent' | 'civilian';

  export type MixamoBoneKey =
    | 'hips'
    | 'spine'
    | 'chest'
    | 'neck'
    | 'head'
    | 'leftArm'
    | 'leftForeArm'
    | 'rightArm'
    | 'rightForeArm'
    | 'leftUpLeg'
    | 'leftLeg'
    | 'rightUpLeg'
    | 'rightLeg';

  export type MixamoBoneMap = Partial<Record<MixamoBoneKey, Object3D>>;

  export interface LoadedCharacterAsset {
    role: CharacterRole;
    scene: Group;
    animations: AnimationClip[];
  }

  export interface CharacterAssetError {
    role: CharacterRole;
    message: string;
  }

  export interface CharacterAssetPack {
    models: Partial<Record<CharacterRole, LoadedCharacterAsset>>;
    errors: CharacterAssetError[];
  }

  export function hasCharacterModel(
    role: CharacterRole,
    available?: readonly string[],
  ): boolean;
  export function resolveMixamoBoneMap(root: Object3D): MixamoBoneMap;
  export function cloneLoadedCharacter(asset: LoadedCharacterAsset): {
    root: Object3D;
    bones: MixamoBoneMap;
    animations: AnimationClip[];
  };
  export function loadCharacterAssets(
    available?: readonly string[],
  ): Promise<CharacterAssetPack>;
  ```
  - **Invariants:** `loadCharacterAssets` ONLY instantiates `GLTFLoader` (`three/examples/jsm/loaders/GLTFLoader.js`) and requests `/models/${role}.glb` for roles where `hasCharacterModel(role, available)` is `true`. Uses `clone` from `three/examples/jsm/utils/SkeletonUtils.js` so `SkinnedMesh` skeletons bind independently per actor. `resolveMixamoBoneMap` strips leading `mixamorig:` or `mixamorig` prefixes case-insensitively (`Hips` → `hips`, `Spine` → `spine`, `Spine1`/`Spine2` → `chest`, `Neck` → `neck`, `Head` → `head`, `LeftArm` → `leftArm`, `LeftForeArm` → `leftForeArm`, `RightArm` → `rightArm`, `RightForeArm` → `rightForeArm`, `LeftUpLeg` → `leftUpLeg`, `LeftLeg` → `leftLeg`, `RightUpLeg` → `rightUpLeg`, `RightLeg` → `rightLeg`).

### C-06 — PBR character materials & articulated humanoid rig (`src/characters/materials.ts` `new`, `src/characters/human-rig.ts` `new`)
- **`src/characters/materials.ts`:**
  ```ts
  export interface OutfitPalette {
    skinHex: number;
    coatHex: number;
    trouserHex: number;
    shirtHex: number;
    accentHex: number;
    hairHex: number;
    hasLongCoat: boolean;
    hasSunglasses: boolean;
  }

  export interface HumanoidMaterialSet {
    skin: MeshPhysicalMaterial;
    coat: MeshPhysicalMaterial;
    trouser: MeshPhysicalMaterial;
    shirt: MeshPhysicalMaterial;
    accent: MeshPhysicalMaterial;
    leather: MeshPhysicalMaterial;
    hair: MeshPhysicalMaterial;
    glasses: MeshPhysicalMaterial;
    all: MeshPhysicalMaterial[];
  }

  export interface CharacterMaterialLibrary {
    neo: HumanoidMaterialSet;
    civilianPresets: HumanoidMaterialSet[];
    setEnvironmentIntensity(intensity: number): void;
  }

  export function createCharacterMaterialLibrary(seed?: number): CharacterMaterialLibrary;
  export function upgradeLoadedModelMaterials(
    root: Object3D,
    envIntensity: number,
  ): Material[];
  ```
  - Builds 3 shared procedural `DataTexture` pairs (`128×128`, `LinearMipmapLinearFilter`, `LinearFilter`, `RepeatWrapping`, `generateMipmaps = true`): skin micro-pore normal+roughness, woven wool/suit normal+roughness, and grain leather normal+roughness.
  - Builds 1 dedicated `neo` `HumanoidMaterialSet` (deep matte black wool trenchcoat, charcoal shirt/trousers, polished boots, `clearcoat: 1.0` dark sunglasses) and 6 varied NYC `civilianPresets` (charcoal/navy/tan overcoats, business suits with ties, casual jackets, diverse natural skin & hair tones) shared across the 20 civilians.
- **`src/characters/human-rig.ts`:**
  ```ts
  export interface CoatPhysicsState {
    backPitch: number;
    backVel: number;
    sideSplay: number;
    sideVel: number;
    flutterPhase: number;
    panelPitch: [number, number, number];
  }

  export interface CoatStepInput {
    horizontalSpeed: number;
    verticalVel: number;
    angularImpulse: number;
    flying: boolean;
    kicking: boolean;
  }

  export function createCoatPhysicsState(): CoatPhysicsState;
  export function stepCoatPhysics(
    coat: CoatPhysicsState,
    input: CoatStepInput,
    dt: number,
  ): void;

  export interface HumanoidPoseInput {
    pos: Vector3;
    yaw: number;
    pitch: number;
    roll?: number;
    horizontalSpeed: number;
    verticalVel: number;
    forwardMove?: number;
    strafeMove?: number;
    mode: Mode;
    wallSide?: -1 | 0 | 1;
    combat?: CombatState;
    bulletTimeActive?: boolean;
    stoppingBullets?: boolean;
    lookUp?: boolean;
    panicking?: boolean;
  }

  export interface HumanoidActor {
    root: Group;
    coat: CoatPhysicsState;
    usingGlb: boolean;
    update(dt: number, input: HumanoidPoseInput): void;
    setRenderMode(mode: NeoRenderMode): void;
  }

  export function createHumanoidActor(options: {
    materials: HumanoidMaterialSet;
    height?: number;
    hasCoatTails?: boolean;
    hasSunglasses?: boolean;
    loadedAsset?: LoadedCharacterAsset;
    envIntensity?: number;
  }): HumanoidActor;
  ```
  - **Invariants:**
    - `stepCoatPhysics`: second-order spring-damper (`stiffness = 34`, `damping = 9.5`) drives `backPitch` from `horizontalSpeed`, `-verticalVel` (falling lifts tails), `flying` streamline angle, and `kicking` flare, plus sinusoidal wind flutter above `18 m/s`; clamps all `panelPitch[i]` to `[0.04, 1.38] rad` so coat panels never clip forward through the legs.
    - `setRenderMode('shadow-only')`: sets `mat.colorWrite = false; mat.depthWrite = false;` on all materials owned by that actor (Neo's dedicated `HumanoidMaterialSet` or Neo's upgraded `.glb` materials) while keeping `mesh.castShadow = true` and `root.visible = true`. `setRenderMode('visible')` restores `colorWrite = true; depthWrite = true;`.

### C-07 — Reactive NYC civilians & Phase 3 Agent takeover (`src/characters/civilians.ts` `new`)
```ts
export type CivilianBehaviorState = 'walk' | 'look_up' | 'flee' | 'claimed';
export type CivilianHazardKind = 'launch' | 'impact' | 'boom' | 'gunfire' | 'combat';

export interface CivilianAgent {
  id: string;
  index: number;
  pos: Vector3;
  vel: Vector3;
  yaw: number;
  walkSpeed: number;
  height: number;
  presetIndex: number;
  state: CivilianBehaviorState;
  stateTimer: number;
  blockX: number;
  blockZ: number;
  perimeterSide: 0 | 1 | 2 | 3;
  perimeterDir: -1 | 1;
  hazardOrigin: Vector3;
}

export interface ClaimedCivilian {
  id: string;
  index: number;
  pos: Vector3;
  yaw: number;
  height: number;
}

export interface CivilianSystem {
  agents: CivilianAgent[];
}

export interface CivilianCrowdRenderer {
  group: Group;
  sync(system: CivilianSystem, worldDt: number): void;
  applyLoadedAsset(asset: LoadedCharacterAsset, envIntensity: number): void;
}

export function createCivilianSystem(world: World, seed?: number): CivilianSystem;
export function notifyCivilianHazard(
  system: CivilianSystem,
  kind: CivilianHazardKind,
  origin: Vector3,
): void;
export function updateCivilians(
  system: CivilianSystem,
  world: World,
  playerPos: Vector3,
  worldDt: number,
): void;
export function claimNearestCivilian(
  system: CivilianSystem,
  pos: Vector3,
  maxRadius?: number,
): ClaimedCivilian | null;
export function createCivilianCrowdRenderer(
  system: CivilianSystem,
  library: CharacterMaterialLibrary,
): CivilianCrowdRenderer;
```
- **Rules & invariants:**
  - Spawns exactly `CIVILIAN.count` (`20`) deterministic slots on block perimeter sidewalks (`sidewalkOffset = 2.2 m` outside `[blockMin, blockMax]`, clear of building footprints `[blockMin + 2, blockMax - 2]` and lamp poles at `±1.5 m`).
  - Patrols clockwise or counter-clockwise (`perimeterDir`) around its assigned `(blockX, blockZ)` perimeter, turning `90°` cleanly at block corners.
  - When horizontal distance to `playerPos` exceeds `CIVILIAN.activeRadius` (`95 m`) and `state !== 'claimed'`, recycles onto a sidewalk perimeter of a block adjacent to `playerPos` outside `CIVILIAN.spawnMinRadius` (`18 m`).
  - `notifyCivilianHazard`: ignores `'claimed'` agents. For `kind === 'launch'`, agents within `CIVILIAN.lookUpRadius` (`45 m`) not currently `'flee'` enter `'look_up'` (`stateTimer = CIVILIAN.lookUpSec`, facing `origin`). For `'impact' | 'boom' | 'gunfire' | 'combat'`, agents within `CIVILIAN.panicRadius` (`55 m`) enter `'flee'` (`stateTimer = CIVILIAN.fleeSec`, `hazardOrigin.copy(origin)`), running away from `hazardOrigin` at `CIVILIAN.fleeSpeed` (`4.8 m/s`).
  - Every `updateCivilians` step runs `resolveCollisions(world, agent.pos, CIVILIAN.radius)` and keeps `agent.pos.y = 0` so no civilian ever enters a building AABB.
  - `claimNearestCivilian(system, pos, maxRadius = Number.POSITIVE_INFINITY)`: finds the active (`state !== 'claimed'`) agent with smallest `pos.distanceTo(agent.pos) <= maxRadius`, sets `agent.state = 'claimed'`, zeros its velocity, and returns a cloned `ClaimedCivilian` snapshot (or `null` if none within `maxRadius`).

### C-08 — Paired PBR city maps, Day/Night `Sky` + `PMREMGenerator` IBL, and Rain/Wetness (`src/city.ts`, `src/atmosphere.ts`)
- **`src/city.ts`:**
  ```ts
  export interface CityEnvironmentUpdate {
    dayBlend: number;
    wetness: number;
  }

  export interface CityBuildResult {
    group: Group;
    boxes: Box[];
    buildingMeshCount: number;
    setEnvironmentState(env: CityEnvironmentUpdate): void;
  }
  ```
  - Consumes `generateCityLayout(rng)` FIRST with the unchanged `mulberry32(CITY.seed)` PRNG stream so `layout.boxes` stays bit-identical to Phase 1–2 (`city.test.ts`).
  - Builds paired **Albedo + Normal + Roughness** maps for:
    - Archetype 0 (Glass curtain wall): `windowsTex.map` + `windowsTex.emissiveMap` + mullion `normalMap` + pane `roughnessMap` (`roughness: 0.16`, `metalness: 0.82`, `envMapIntensity: 1.35`).
    - Archetype 1 (Art-deco concrete): `concreteTex.map` + fluted panel `normalMap` + `roughnessMap` (`roughness: 0.64`, `metalness: 0.2`).
    - Archetype 2 (NYC masonry brick): `brickTex.map` + running-bond mortar `normalMap` + `roughnessMap` (`roughness: 0.82`, `metalness: 0.08`).
    - Street asphalt (`groundMat`): `asphaltTex.map` + cracked aggregate `normalMap` + puddle `roughnessMap`.
  - Adds subtle instanced streetlamp ground light-pool planes (`MeshBasicMaterial`, additive, `depthWrite: false`) under `layout.lampHeads`, visible at night (`opacity = 0.26 * (1 - dayBlend)`) and hidden when `dayBlend > 0.98`.
  - `setEnvironmentState({ dayBlend, wetness })` clamps inputs to `[0, 1]`, scales building window `emissiveIntensity` from `[0.75, 0.5, 0.4]` (night) to `0.06×` (day), dims lamp heads (`0xbaffd8 → 0x38403c`) and neon signs, and interpolates `groundMat.roughness` (`lerp(0.92, 0.42, wetness)`), `groundMat.envMapIntensity` (`lerp(0.25, 1.25, wetness)`), `groundMat.normalScale` (`lerp(1.0, 0.45, wetness)`), and `propMat.roughness` (`lerp(0.86, 0.54, wetness)`).
- **`src/atmosphere.ts`:**
  ```ts
  export interface AtmosphereState {
    targetDay: 0 | 1;
    dayBlend: number;
    targetWet: 0 | 1;
    wetness: number;
    rainScale: number;
  }

  export interface Atmosphere {
    state: AtmosphereState;
    sky: Mesh;
    toggleDayNight(): boolean;
    toggleRain(): boolean;
    setRainScale(scale: number): void;
    update(focusPos: Vector3, worldDt: number, realDt?: number): void;
    dispose(): void;
  }

  export function createAtmosphereState(): AtmosphereState;
  export function toggleDayNightState(state: AtmosphereState): boolean;
  export function toggleRainState(state: AtmosphereState): boolean;
  export function stepAtmosphereState(state: AtmosphereState, realDt: number): void;
  export function createAtmosphere(scene: Scene, renderer?: WebGLRenderer): Atmosphere;
  ```
  - Startup (`createAtmosphereState`): `{ targetDay: 0, dayBlend: 0, targetWet: 1, wetness: 1, rainScale: 1 }` (`D-04`).
  - Adds Three.js `Sky` (`three/examples/jsm/objects/Sky.js`, `sky.scale.setScalar(10000)`, `sky.frustumCulled = false`). In Night→Day transition, updates `Sky` uniforms (`turbidity`, `rayleigh`, `mieCoefficient`, `mieDirectionalG`, `sunPosition`), `FogExp2` color (`0x0a140c ↔ 0x9ab8cc`) and density (`0.0045 ↔ 0.00085`), `HemisphereLight`, and the shadow-casting key `DirectionalLight` (2048 shadow map snapped to 2 m around `focusPos`, interpolating moon offset `(80, 180, 60)` / `0xb2ffd6` / `1.85` ↔ sun direction at `38°` elevation / `0xfff4e0` / `3.4`).
  - When `renderer` is provided, pre-bakes `nightEnvRT` and `dayEnvRT` once at initialization via `PMREMGenerator.fromScene(skyBakeScene, 0.02, 0.1, 5000)` with `showSunDisc = 0` (`NF-03`), disposes the `PMREMGenerator` shader helper immediately after baking, assigns `scene.environment = state.dayBlend >= 0.5 ? dayEnvRT.texture : nightEnvRT.texture`, and updates `scene.environmentIntensity = lerp(0.55, 1.15, state.dayBlend)`.
  - Rain `LineSegments` sets `rain.geometry.setDrawRange(0, Math.floor(RAIN.count * state.rainScale) * 2)`, `rainMat.opacity = 0.34 * state.wetness * lerp(1, 0.65, state.dayBlend)`, and `rain.visible = state.wetness > 0.02`, skipping the particle CPU loop when `!rain.visible || worldDt <= 0`.

### C-09 — `FirstPersonRig` scene hook & `EffectComposer` pipeline (`src/rig.ts`, `src/postprocessing.ts` `new`)
- **`src/rig.ts`:**
  - Add `renderScene(renderer: WebGLRenderer): void` to `FirstPersonRig` (`renderer.render(scene, camera)` without `clearDepth()`), keeping existing `render(renderer)` (`renderer.clearDepth(); renderer.render(scene, camera);`) intact.
- **`src/postprocessing.ts`:**
  ```ts
  export type ColorGradeMode = 'matrix' | 'natural';

  export interface PostProcessingState {
    targetGrade: ColorGradeMode;
    gradeBlend: number;
    gtaoEnabled: boolean;
    gtaoAutoDisabled: boolean;
    rainScale: number;
    lastFallbackAtSec: number;
  }

  export interface PostProcessorOptions {
    renderer: WebGLRenderer;
    scene: Scene;
    camera: PerspectiveCamera;
    rig: FirstPersonRig;
    getExcludedFromGtao: () => Object3D[];
  }

  export interface PostProcessor {
    state: PostProcessingState;
    toggleColorGrade(): ColorGradeMode;
    setDayBlend(dayBlend: number): void;
    setOverlayEnabled(enabled: boolean): void;
    reportMedianFps(medianFps: number, statsClockSec: number, sampleCount: number): number;
    resize(width: number, height: number, pixelRatio: number): void;
    render(dt: number): void;
    dispose(): void;
  }

  export function createPostProcessingState(): PostProcessingState;
  export function toggleColorGradeState(state: PostProcessingState): ColorGradeMode;
  export function stepPostProcessingState(state: PostProcessingState, dt: number): void;
  export function evaluatePerformanceFallback(
    state: PostProcessingState,
    medianFps: number,
    statsClockSec: number,
    sampleCount: number,
  ): boolean;
  export function createPostProcessor(options: PostProcessorOptions): PostProcessor;
  ```
  - **Pass ordering & invariants:**
    1. `RenderPass(scene, camera)`
    2. Guarded half-res `GTAOPass(scene, camera, halfW, halfH)` (`blendIntensity = 0.78`, `updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 })`): before delegating to `GTAOPass.prototype.render`, hides every currently-visible object returned by `getExcludedFromGtao()` (`[atmosphere.sky]` plus `[neoActor.root]` whenever `neoRenderMode === 'shadow-only'`) and restores their `.visible` flags immediately afterward.
    3. `OverlayCompositePass` (`enabled = showFirstPersonRig`, `needsSwap = true`): clears its dedicated `overlayTarget` (`HalfFloatType`, matching MSAA `samples`) to `(0, 0, 0, 0)`, calls `rig.renderScene(renderer)`, and renders a fullscreen composite quad (`mix(base.rgb, over.rgb, over.a)`) into `writeBuffer`.
    4. `UnrealBloomPass(new Vector2(w, h), POST.bloomStrength, POST.bloomRadius, POST.bloomThreshold)`
    5. `OutputPass()` (`ACESFilmicToneMapping` + sRGB transfer)
    6. `ShaderPass(MatrixGradingShader)` (`uGradeBlend = state.gradeBlend`, `uDayBlend = dayBlend`, `uVignette = POST.vignetteIntensity`).

---

# Part B — Do

## 5. Baseline and preflight

Run before the first edit; any mismatch is a stop condition (§8).

- **Baseline:** branch `main`, commit `b557742` (`git rev-parse --short HEAD` → `b557742`).
- **Anchors** (every command below must output `<path>:1`):
  - `git grep --no-index -F -c -e 'export default defineConfig({' -- vite.config.ts` → `vite.config.ts:1`
  - `git grep --no-index -F -c -e '/// <reference types="vite/client" />' -- src/vite-env.d.ts` → `src/vite-env.d.ts:1`
  - `git grep --no-index -F -c -e 'export const CAMERA = {' -- src/config.ts` → `src/config.ts:1`
  - `git grep --no-index -F -c -e 'export const PROJECTILE = {' -- src/config.ts` → `src/config.ts:1`
  - `git grep --no-index -F -c -e 'export function nearestWall(' -- src/collision.ts` → `src/collision.ts:1`
  - `git grep --no-index -F -c -e 'finds nearestWall at 0.6 m with normal (-1, 0, 0) and returns null for a 2 m gap' -- src/collision.test.ts` → `src/collision.test.ts:1`
  - `git grep --no-index -F -c -e 'export interface InputOptions {' -- src/input.ts` → `src/input.ts:1`
  - `git grep --no-index -F -c -e '  function onKeyUp(e: { code: string }): void {' -- src/input.ts` → `src/input.ts:1`
  - `git grep --no-index -F -c -e 'captures LMB punch, MMB/KeyF kick, RMB guard hold, KeyE hold, non-repeat KeyT, and clears on resetHeld' -- src/input.test.ts` → `src/input.test.ts:1`
  - `git grep --no-index -F -c -e 'export interface CityBuildResult {' -- src/city.ts` → `src/city.ts:1`
  - `git grep --no-index -F -c -e 'throws at startup when the 2D canvas context is unavailable' -- src/city.test.ts` → `src/city.test.ts:1`
  - `git grep --no-index -F -c -e 'export interface Atmosphere {' -- src/atmosphere.ts` → `src/atmosphere.ts:1`
  - `git grep --no-index -F -c -e 'export interface FirstPersonRig {' -- src/rig.ts` → `src/rig.ts:1`
  - `git grep --no-index -F -c -e '  function render(renderer: WebGLRenderer): void {' -- src/rig.ts` → `src/rig.ts:1`
  - `git grep --no-index -F -c -e '            <li>T — dummy 3-round burst · H — toggle this panel</li>' -- index.html` → `index.html:1`
  - `git grep --no-index -F -c -e 'function main(): void {' -- src/main.ts` → `src/main.ts:1`
  - `git grep --no-index -F -c -e '    renderer.info.reset();' -- src/main.ts` → `src/main.ts:1`
  - `git grep --no-index -F -c -e '# Matrix Sandbox — specification (Phases 1–2)' -- docs/specs/matrix-sandbox.md` → `docs/specs/matrix-sandbox.md:1`
  - `git grep --no-index -F -c -e '## Known limits' -- docs/specs/matrix-sandbox.md` → `docs/specs/matrix-sandbox.md:1`
- **Commands (`package.json`):** `pnpm check`, `pnpm build`, `pnpm test:e2e`, `pnpm prerelease`.
- **Dependencies (`pnpm-lock.yaml`, zero new packages added):**
  - `three` `0.186.1` + `@types/three` `0.186.0`: verified signatures in `node_modules/@types/three` and `node_modules/three/examples/jsm/` for `Sky` (`objects/Sky.js`), `GLTFLoader` (`loaders/GLTFLoader.js`), `clone` (`utils/SkeletonUtils.js`), `mergeGeometries` (`utils/BufferGeometryUtils.js`), `EffectComposer` (`postprocessing/EffectComposer.js`), `RenderPass` (`postprocessing/RenderPass.js`), `GTAOPass` (`postprocessing/GTAOPass.js`), `UnrealBloomPass` (`postprocessing/UnrealBloomPass.js`), `ShaderPass` (`postprocessing/ShaderPass.js`), `OutputPass` (`postprocessing/OutputPass.js`), `Pass` / `FullScreenQuad` (`postprocessing/Pass.js`), `PMREMGenerator` (`src/extras/PMREMGenerator.d.ts`), `MeshPhysicalMaterial`, and `DataTexture`.
  - `vite` `8.3.4`, `vitest` `5.0.3`, `typescript` `7.0.2`, `@biomejs/biome` `2.6.10`, `@playwright/test` `1.64.0`.
- **Pre-existing failures:** Run `pnpm check` once before editing and record baseline status.

---

## 6. Steps

### S-01 · R-16, R-19, R-20, D-02, D-05, C-01, C-02, C-03 — Add tuning constants, padded `raycastWorld`, and `V`/`N`/`R`/`G` input bindings
- **Prerequisites:** `none`
- **Files:** `src/config.ts` (edit), `src/collision.ts` (edit), `src/collision.test.ts` (edit), `src/input.ts` (edit), `src/input.test.ts` (edit)
- **Anchors:**
  - `src/config.ts`: `'export const CAMERA = {'` and `'export const PROJECTILE = {'`
  - `src/collision.ts`: `'export function nearestWall('`
  - `src/collision.test.ts`: `'finds nearestWall at 0.6 m with normal (-1, 0, 0) and returns null for a 2 m gap'`
  - `src/input.ts`: `'export interface InputOptions {'` and `'  function onKeyUp(e: { code: string }): void {'`
  - `src/input.test.ts`: `'captures LMB punch, MMB/KeyF kick, RMB guard hold, KeyE hold, non-repeat KeyT, and clears on resetHeld'`
- **Operation:** Extend `CAMERA` and append `CIVILIAN`, `ATMOSPHERE`, and `POST` in `src/config.ts` per `C-01`; append `RaycastHit` and `raycastWorld` in `src/collision.ts` per `C-02` + unit tests in `src/collision.test.ts`; extend `InputOptions` and `onKeyDown` in `src/input.ts` per `C-03` + unit tests in `src/input.test.ts`.
- **Edit:**
  - `src/collision.ts`: implement slab intersection over grid-queried boxes expanded by `padding` and ground plane `y = padding` (`C-02`), handling interior starts (`t = 0`), axis-parallel rays (`Math.abs(delta) < 1e-8`), and multi-cell spans.
  - `src/input.ts`: add `onToggleCamera`, `onToggleDayNight`, `onToggleRain`, `onToggleColorGrade` callbacks on non-repeat `KeyV`, `KeyN`, `KeyR`, `KeyG` when active.
- **Preserve:** Existing `groundHeightAt`, `resolveCollisions`, `nearestWall`, `consumeIntent` (`KeyC` descend), and `consumeCombatInput` behavior.
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes, including new `raycastWorld` tests (wall hit with `0.22 m` padding stops at `x = -0.22` with normal `(-1, 0, 0)`, ground plane hit at `y = 0.22`, unobstructed ray returns `null`) and `input.test.ts` verifying non-repeat `KeyV`/`KeyN`/`KeyR`/`KeyG` fire once while `repeat: true` and unlocked presses are ignored.

### S-02 · R-16, D-02, D-04, D-05, C-04 — Implement FP/TP camera rig with collision pull-in and supersonic framing
- **Prerequisites:** `S-01`
- **Files:** `src/camera.ts` (`new`), `src/camera.test.ts` (`new`)
- **Anchor:** `new file`
- **Operation:** Create `src/camera.ts` implementing `C-04` and `src/camera.test.ts` testing transitions, collision pull-in, and supersonic framing.
- **Edit:**
  - `createCameraRigState()`, `toggleCameraMode(rig)`, and `computeCameraFrame(rig, input, world, dt)` per `C-04`.
  - In `computeCameraFrame`: ease `rig.blend`, compute over-the-shoulder `desiredTpPos`, clamp/pull in distance via `raycastWorld(world, pivot, desiredTpPos, CAMERA.tpCollisionRadius)`, converge TP aim onto `pivot + forward * CAMERA.tpLookDistance`, apply `tpSuperFovBoost` in supersonic flight, and output `showFirstPersonRig` and `neoRenderMode`.
- **Preserve:** Exact FP eye position, rotation, and `baseFov` when `rig.blend === 0` (`D-04`).
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes, including `src/camera.test.ts` asserting FP startup identity, `toggleCameraMode` easing `showFirstPersonRig` (`true → false`) and `neoRenderMode` (`'shadow-only' → 'visible'`), building wall behind player clamping camera outside `box.maxZ + 0.22` (negative/obstruction case), street floor clamp `y >= 0.22`, and supersonic flight centering shoulder offset + boosting FOV.

### S-03 · R-17, NF-02, D-03, D-06, C-05 — Add zero-404 Vite `.glb` virtual module and `asset-loader.ts`
- **Prerequisites:** `none`
- **Files:** `vite.config.ts` (edit), `src/vite-env.d.ts` (edit), `src/characters/asset-loader.ts` (`new`)
- **Anchors:**
  - `vite.config.ts`: `'export default defineConfig({'`
  - `src/vite-env.d.ts`: `'/// <reference types="vite/client" />'`
  - `src/characters/asset-loader.ts`: `new file`
- **Operation:** Add `characterModelsPlugin()` to `vite.config.ts` and module declaration to `src/vite-env.d.ts`; create `src/characters/asset-loader.ts` per `C-05`.
- **Edit:**
  - `vite.config.ts`: scan `resolve(root, 'public/models')` via `node:fs` (`existsSync`, `readdirSync`) for `neo.glb`, `agent.glb`, `civilian.glb`; expose `export const availableCharacterModels = [...]` from `'virtual:character-models'`; watch directory changes in dev mode. Keep `tsconfig.json` `include` unchanged (`vite.config.ts` is loaded by Vite/Vitest and checked by Biome).
  - `src/characters/asset-loader.ts`: implement `hasCharacterModel`, `resolveMixamoBoneMap` (matching `mixamorigHips`, `mixamorig:Hips`, `Hips`, etc.), `cloneLoadedCharacter` (`SkeletonUtils.clone`), and `loadCharacterAssets` (skipping absent roles with zero network fetches; recording load errors in `pack.errors`).
- **Preserve:** Existing Vite `build.target = 'es2022'` and zero requests when `public/models/` does not exist.
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes with `virtual:character-models` resolved cleanly in both `tsc --noEmit` and Vitest.

### S-04 · R-17, D-06, C-06 — Build PBR character material library, articulated humanoid rig, and spring-damper trenchcoat
- **Prerequisites:** `S-01`, `S-03`
- **Files:** `src/characters/materials.ts` (`new`), `src/characters/human-rig.ts` (`new`)
- **Anchor:** `new file`
- **Operation:** Create `src/characters/materials.ts` and `src/characters/human-rig.ts` per `C-06`.
- **Edit:**
  - `src/characters/materials.ts`: deterministic `mulberry32` heightfield → normal + roughness `DataTexture` generator (`LinearMipmapLinearFilter`, `LinearFilter`, `RepeatWrapping`, `generateMipmaps = true`) for micro-pore skin, woven wool/suit fabric, and leather; dedicated `neo` `HumanoidMaterialSet` (with `clearcoat: 1.0` reflective sunglasses) + 6 `civilianPresets` + `upgradeLoadedModelMaterials`.
  - `src/characters/human-rig.ts`: `createCoatPhysicsState` & `stepCoatPhysics` (3-panel spring-damper with `[0.04, 1.38] rad` anti-inversion bounds); `createHumanoidActor` constructing either a cloned `.glb` (`AnimationMixer` + `MixamoBoneMap`) or the sculpted procedural humanoid rig (`mergeGeometries` per bone segment: torso/shoulders/lapels/collar/tie, head/jaw/hair/sunglasses, upper/lower arms & hands, thighs/calves/shoes, and 3 articulated trenchcoat panels); `updateHumanoidActor` solving idle breathing, walk/sprint stride, wall-run tilt, guard, bullet-stop palm, 4-hit Wing Chun strikes, high kick, horizontal supersonic flight posture, Bullet Time backward dodge lean, civilian look-up, and panic run; `setRenderMode('shadow-only' | 'visible')`.
- **Preserve:** Shared civilian material presets remain unaffected when Neo switches `setRenderMode('shadow-only')`.
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → `tsc --noEmit` and `biome check .` pass cleanly on both new modules.

### S-05 · R-18, D-06, C-07 — Implement reactive NYC civilians, Phase 3 Agent takeover hook, and character unit tests
- **Prerequisites:** `S-04`
- **Files:** `src/characters/civilians.ts` (`new`), `src/characters/characters.test.ts` (`new`)
- **Anchor:** `new file`
- **Operation:** Create `src/characters/civilians.ts` per `C-07` and comprehensive unit tests in `src/characters/characters.test.ts`.
- **Edit:**
  - `src/characters/civilians.ts`: `createCivilianSystem` (20 deterministic pedestrians on block perimeter sidewalks outside building footprints), `notifyCivilianHazard` (`'launch'` → `'look_up'`, `'impact' | 'boom' | 'gunfire' | 'combat'` → `'flee'`), `updateCivilians` (perimeter steering, panic fleeing, `resolveCollisions` AABB enforcement, and `activeRadius` sidewalk recycling), `claimNearestCivilian` (`'claimed'` takeover seam), and `createCivilianCrowdRenderer` (20 `HumanoidActor` instances synced to `system.agents`, hiding `'claimed'` slots and supporting optional `civilian.glb` swap via `applyLoadedAsset`).
  - `src/characters/characters.test.ts`: test `hasCharacterModel` (empty manifest → `false`), `resolveMixamoBoneMap` (both `mixamorigHips` and `mixamorig:Hips`), `stepCoatPhysics` (high speed + dive lift + never drops below `0.04 rad`), `HumanoidActor.setRenderMode('shadow-only')` (toggles Neo material `colorWrite`/`depthWrite` without mutating `civilianPresets`), `createCivilianSystem` & `updateCivilians` (20 agents stay outside all `world.boxes` during both normal walk and panicked flight), `notifyCivilianHazard` (`launch` → `'look_up'`, `gunfire` → `'flee'`), and `claimNearestCivilian` (claims closest within `maxRadius`, ignores already-claimed slot on second call, returns `null` when out of range).
- **Preserve:** Deterministic `CITY.seed` city layout PRNG stream (civilian system uses its own seeded `mulberry32`).
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes all character, coat, loader, and civilian unit tests.

### S-06 · R-19, R-20, NF-01, NF-03, D-04, C-08 — Upgrade city to paired PBR maps and atmosphere to Day/Night `Sky` + cached `PMREMGenerator` IBL + Rain/Wetness
- **Prerequisites:** `S-01`
- **Files:** `src/city.ts` (edit), `src/city.test.ts` (edit), `src/atmosphere.ts` (edit), `src/atmosphere.test.ts` (`new`)
- **Anchors:**
  - `src/city.ts`: `'export interface CityBuildResult {'`
  - `src/city.test.ts`: `'throws at startup when the 2D canvas context is unavailable'`
  - `src/atmosphere.ts`: `'export interface Atmosphere {'`
  - `src/atmosphere.test.ts`: `new file`
- **Operation:** Upgrade `src/city.ts` with paired Albedo + Normal + Roughness textures, streetlamp light-pool meshes, and `setEnvironmentState` per `C-08`; extend `src/city.test.ts`; upgrade `src/atmosphere.ts` with `Sky`, dual-cached `PMREMGenerator` environment maps, Day/Night & Rain/Wetness state transitions, and `setRainScale` per `C-08`; add `src/atmosphere.test.ts`.
- **Edit:**
  - `src/city.ts`: keep `const rng = mulberry32(CITY.seed); const layout = generateCityLayout(rng);` untouched at top of `buildCity`; generate paired `map` (`CanvasTexture` via `makeCanvas`, preserving fail-fast `get2dContext` check) + `normalMap` & `roughnessMap` (`DataTexture`, trilinear mipmapped) for glass curtain walls, fluted art-deco concrete, running-bond brick, and cracked puddle asphalt; add instanced streetlamp light-pool planes; return `setEnvironmentState({ dayBlend, wetness })`.
  - `src/atmosphere.ts`: export pure state helpers (`createAtmosphereState`, `toggleDayNightState`, `toggleRainState`, `stepAtmosphereState`) and `createAtmosphere(scene, renderer?)` with `Sky`, pre-baked `nightEnvRT`/`dayEnvRT` (`PMREMGenerator` with `showSunDisc = 0`), sun/moon light interpolation, fog transitions, and rain draw-range/visibility scaling.
- **Preserve:** `city.boxes` bit-for-bit equality with `generateCityLayout(mulberry32(CITY.seed))`, `buildingMeshCount <= 3`, and startup `2D` canvas context failure throw.
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes, including `city.test.ts` asserting `normalMap` and `roughnessMap` on all 3 building `InstancedMesh`es + ground and `setEnvironmentState` dimming window emissives in daytime & lowering ground roughness when wet, plus `atmosphere.test.ts` verifying startup Night+Rain defaults (`D-04`) and smooth `dayBlend`/`wetness` easing.

### S-07 · R-16, R-20, NF-01, D-04, C-09 — Implement `FirstPersonRig.renderScene` and MSAA-safe `EffectComposer` pipeline with NF-01 auto-fallback
- **Prerequisites:** `S-01`
- **Files:** `src/rig.ts` (edit), `src/postprocessing.ts` (`new`), `src/postprocessing.test.ts` (`new`)
- **Anchors:**
  - `src/rig.ts`: `'export interface FirstPersonRig {'` and `'  function render(renderer: WebGLRenderer): void {'`
  - `src/postprocessing.ts`: `new file`
  - `src/postprocessing.test.ts`: `new file`
- **Operation:** Add `renderScene(renderer)` to `src/rig.ts` and create `src/postprocessing.ts` + `src/postprocessing.test.ts` per `C-09`.
- **Edit:**
  - `src/rig.ts`: expose `renderScene(renderer)` (`renderer.render(scene, camera)`), keeping `render(renderer)` calling `renderer.clearDepth(); renderScene(renderer);`.
  - `src/postprocessing.ts`: implement pure state & fallback helpers (`createPostProcessingState`, `toggleColorGradeState`, `stepPostProcessingState`, `evaluatePerformanceFallback`) and `createPostProcessor` (`HalfFloatType` `EffectComposer` with extension-gated `samples = 4`, `RenderPass`, guarded half-res `GTAOPass`, transparent-target `OverlayCompositePass`, `UnrealBloomPass`, `OutputPass`, and day/night-aware `MatrixGradingShader` `ShaderPass` with vignette).
  - `src/postprocessing.test.ts`: verify startup `'matrix'` (`gradeBlend = 1`), `KeyG` easing to `'natural'` (`gradeBlend → 0`), warmup guard (FPS `< 55` before `5 s` or `< 120` samples does NOT disable GTAO — negative case), Stage 1 fallback (`< 55 FPS` after warmup disables `gtaoEnabled`), and Stage 2 fallback (second `< 55 FPS` after `5 s` cooldown reduces `rainScale` to `0.5`).
- **Preserve:** Existing `FirstPersonRig.update`, `resize`, and `render` behavior.
- **Check:** `pnpm check` from `/home/user/workspace/Projects/matrix-sandbox` → passes all unit, type, and Biome checks.

### S-08 · R-16, R-17, R-18, R-19, R-20, NF-01, NF-02, NF-03, D-02, D-04, C-03..C-09 — Wire Phase 2.1 systems in `src/main.ts` and update `index.html` controls
- **Prerequisites:** `S-02`, `S-05`, `S-06`, `S-07`
- **Files:** `index.html` (edit), `src/main.ts` (edit)
- **Anchors:**
  - `index.html`: `'            <li>T — dummy 3-round burst · H — toggle this panel</li>'`
  - `src/main.ts`: `'function main(): void {'` and `'    renderer.info.reset();'`
- **Operation:** Update `#controls` in `index.html` with `V`, `N`, `R`, `G`; wire `cameraRig`, `neoActor`, `civilians` + `civilianCrowd`, async `loadCharacterAssets`, `atmosphere` + `city.setEnvironmentState`, single-pass shadow updates, and `postProcessor` in `src/main.ts`.
- **Edit:**
  - `index.html`: add controls line `<li>V — FP / TP camera · N — Day / Night · R — Rain / Dry · G — Matrix / Natural color</li>` above the `T / H` item.
  - `src/main.ts`:
    - Set `renderer.shadowMap.autoUpdate = false`.
    - Pass `renderer` into `createAtmosphere(scene, renderer)`.
    - Create `materialLib = createCharacterMaterialLibrary(CITY.seed ^ 0x9e37)`, `neoActor = createHumanoidActor({ materials: materialLib.neo, hasCoatTails: true, hasSunglasses: true })` (`scene.add(neoActor.root)`), `civilians = createCivilianSystem(world, CITY.seed ^ 0x4c1b)`, and `civilianCrowd = createCivilianCrowdRenderer(civilians, materialLib)` (`scene.add(civilianCrowd.group)`).
    - Kick off `void loadCharacterAssets().then((pack) => { ... })`: if `pack.models.neo`, replace `neoActor` in `scene` preserving current render mode; if `pack.models.civilian`, call `civilianCrowd.applyLoadedAsset(pack.models.civilian, currentEnvIntensity)`.
    - Instantiate `cameraRig = createCameraRigState()` and `postProcessor = createPostProcessor({ renderer, scene, camera, rig, getExcludedFromGtao: () => (lastNeoRenderMode === 'shadow-only' ? [atmosphere.sky, neoActor.root] : [atmosphere.sky]) })`.
    - Connect `createInput` callbacks: `onToggleCamera: () => { toggleCameraMode(cameraRig); }`, `onToggleDayNight: () => { atmosphere.toggleDayNight(); }`, `onToggleRain: () => { atmosphere.toggleRain(); }`, `onToggleColorGrade: () => { postProcessor.toggleColorGrade(); }`.
    - Forward `GameEvent` (`launch`, `impact`, `boom`), `onSwing` (`'combat'`), and dummy muzzle fire (`'gunfire'`) to `notifyCivilianHazard`.
    - Inside fixed-step loop: call `updateCivilians(civilians, world, state.pos, worldDt)`.
    - Inside `frame()`: step `atmosphere.update(state.pos, worldDt, dt)` (when unpaused and not hit-stopped; still sync `city.setEnvironmentState` and `materialLib.setEnvironmentIntensity` + `postProcessor.setDayBlend`), update `neoActor.update(rigDt, ...)` and `civilianCrowd.sync(civilians, worldDt)`, compute `camFrame = computeCameraFrame(cameraRig, ..., world, dt)`, apply `camera.position`, `camera.rotation`, `camera.fov`, `neoActor.setRenderMode(camFrame.neoRenderMode)`, `postProcessor.setOverlayEnabled(camFrame.showFirstPersonRig)`, only update `rig.update(...)` when `camFrame.showFirstPersonRig`, set `renderer.shadowMap.needsUpdate = true`, `renderer.info.reset()`, and `postProcessor.render(dt)`.
    - On the 1 s rolling FPS stats refresh (enabled in runtime fallback tracking, displaying HUD text only in `import.meta.env.DEV`), pass `(medianFps, statsClockSec, frameSamples.length)` to `postProcessor.reportMedianFps(...)` and forward any updated `rainScale` to `atmosphere.setRainScale(...)`.
    - On `window` `'resize'`, also call `postProcessor.resize(window.innerWidth, window.innerHeight, renderer.getPixelRatio())`.
- **Preserve:** Startup defaults (`FP + Night + Rain + Matrix Green`), hit-stop freeze gating, Pointer Lock pause/resume audio silencing, and all 3 Playwright smoke tests in `e2e/smoke.spec.ts`.
- **Check:** `pnpm prerelease` from `/home/user/workspace/Projects/matrix-sandbox` → `pnpm check && pnpm build && pnpm test:e2e` all pass with zero `pageerror`, zero `console.error`, and zero external/404 requests.

### S-09 · R-16..R-20, D-01..D-06 — Distill Phase 2.1 truths into `docs/specs/matrix-sandbox.md` and mark ADR 0002 Accepted
- **Prerequisites:** `S-08`
- **Files:** `docs/specs/matrix-sandbox.md` (edit), `docs/adr/0002-realism-rendering-and-characters.md` (edit)
- **Anchors:**
  - `docs/specs/matrix-sandbox.md`: `'# Matrix Sandbox — specification (Phases 1–2)'` and `'## Known limits'`
  - `docs/adr/0002-realism-rendering-and-characters.md`: `'Status: Proposed · 2026-12-17 (rev 1)'`
- **Operation:** Distill `R-16`–`R-20`, behavioral homes (`src/camera.ts`, `src/postprocessing.ts`, `src/characters/*`), new contracts (`raycastWorld`, `claimNearestCivilian`, `virtual:character-models`), updated `src/config.ts` table, invariants, input bindings (`V`, `N`, `R`, `G`), and decisions `D-01`–`D-06` into `docs/specs/matrix-sandbox.md`; update `ADR 0002` status from `Proposed` to `Accepted`. (Delete this plan file only after post-implementation `review-change` passes.)
- **Edit:** Update spec title to `Phases 1–2.1`, behavioral homes list, `R-03`/`R-16`–`R-20`, input rules, Phase 3 takeover contract `claimNearestCivilian`, config table (`CAMERA`, `CIVILIAN`, `ATMOSPHERE`, `POST`), invariants (single shadow-map update, MSAA-safe overlay composite, zero-404 `.glb` discovery, dual-cached PMREM), and Phase 2.1 decisions.
- **Preserve:** Existing Phase 1 and Phase 2 specification facts and invariants.
- **Check:** `pnpm prerelease` from `/home/user/workspace/Projects/matrix-sandbox` → passes cleanly.

---

## 7. Verification matrix

| R / invariant | Scenario and fixture | Expected | Test path or manual procedure | Command (cwd: repo root) | Step |
|---|---|---|---|---|---|
| `R-16` / `C-02` world raycast | Segment from `(0, 5, 5)` toward `(5, 5, 5)` against `tower [0..10]×[0..50]×[0..10]` with `padding = 0.22`; ray into ground `y = 0` | Hits west face at `x = -0.22`, `normal = (-1, 0, 0)`; ground ray stops at `y = 0.22`, `normal = (0, 1, 0)`; clear ray → `null` | `src/collision.test.ts` (real `World`, no mocks) | `pnpm check` | `S-01` |
| `R-16`, `R-19`, `R-20` / `C-03` keybindings | `KeyV`, `KeyN`, `KeyR`, `KeyG` pressed with `repeat: false`, `repeat: true`, and `isLocked: () => false`; `KeyC` held in flight | Each toggle fires once on non-repeat while locked, `0` times on repeat or unlocked; `KeyC` still sets `descend: true` | `src/input.test.ts` (real `createInput`) | `pnpm check` | `S-01` |
| `R-16` / `C-04` FP↔TP framing & collision | Startup state; `toggleCameraMode` stepped over `1 s`; building box directly behind player; supersonic flight at `220 m/s` | Startup `blend = 0`, `showFirstPersonRig = true`, `neoRenderMode = 'shadow-only'`; TP `blend = 1`, `showFirstPersonRig = false`, `neoRenderMode = 'visible'`; wall clamps `z >= box.maxZ + 0.22`; supersonic boosts FOV by `+6°` | `src/camera.test.ts` (real `World` + `computeCameraFrame`) | `pnpm check` | `S-02` |
| `R-17`, `NF-02` / `C-05` zero-404 `.glb` loader & Mixamo bones | Empty `availableCharacterModels` (`[]`); synthetic `Object3D` hierarchy with `mixamorigHips` and `mixamorig:LeftForeArm` | `hasCharacterModel('neo', []) === false`; `loadCharacterAssets([])` returns empty `models` with `0` network calls; `resolveMixamoBoneMap` binds `hips` and `leftForeArm` | `src/characters/characters.test.ts` | `pnpm check` | `S-03`, `S-05` |
| `R-17` / `C-06` coat physics & shadow-only material isolation | `stepCoatPhysics` at `0 m/s`, `16 m/s` sprint, `-25 m/s` fall, and `220 m/s` flight; `neo.setRenderMode('shadow-only')` | Coat panels lift with speed/fall, flutter in supersonic flight, and stay within `[0.04, 1.38] rad`; Neo materials flip `colorWrite = false` while `civilianPresets[0].coat.colorWrite` remains `true` | `src/characters/characters.test.ts` | `pnpm check` | `S-04`, `S-05` |
| `R-18` / `C-07` civilian steering, panic, & Phase 3 takeover | 20 civilians stepped `10 s` around city `World`; `notifyCivilianHazard('launch')` & `('gunfire')`; `claimNearestCivilian` called twice | `0` civilians overlap any `Box`; nearby agents enter `'look_up'` on launch and `'flee'` away from gunfire; first `claimNearestCivilian` returns nearest slot & marks `'claimed'`, second call skips it | `src/characters/characters.test.ts` (real `generateCityLayout` `World`) | `pnpm check` | `S-05` |
| `R-19`, `R-20`, `NF-01` / `C-08` PBR city & day/night/rain state | `buildCity(fakeCanvasFactory)`; `setEnvironmentState({ dayBlend: 1, wetness: 0 })`; `stepAtmosphereState` after `toggleDayNightState` & `toggleRainState` | `buildingMeshCount <= 3`; all 3 archetypes + ground have `map`, `normalMap`, `roughnessMap`; daytime dims window emissives to `0.06×`; dry raises `groundMat.roughness` from `0.42` to `0.92` | `src/city.test.ts`, `src/atmosphere.test.ts` (`fakeCanvasFactory` double for 2D canvas) | `pnpm check` | `S-06` |
| `R-20`, `NF-01` / `C-09` grading & FPS auto-fallback | `evaluatePerformanceFallback` at `48 FPS` before warmup (`2 s`), after warmup (`6 s`, `180` samples), and after cooldown (`12 s`, `360` samples) | Before warmup: `gtaoEnabled` stays `true`; Stage 1 (`6 s`): `gtaoEnabled` becomes `false`; Stage 2 (`12 s`): `rainScale` becomes `0.5`; `KeyG` eases `gradeBlend` `1 → 0` | `src/postprocessing.test.ts` | `pnpm check` | `S-07` |
| `NF-02` & preserved startup / E2E smoke | Production bundle booted in Playwright Chromium (SwiftShader WebGL2): normal boot (2 RAF ticks), WebGL2 disabled, Pointer Lock refused | `#start-screen` & `#jack-in` visible, `0` `pageerror`, `0` `console.error`, `0` external/404 requests; WebGL2 fallback and Pointer Lock refusal messages intact | `e2e/smoke.spec.ts` (real Vite preview server + Chromium WebGL2) | `pnpm prerelease` | `S-08`, `S-09` |
| `NF-01`, `R-16`–`R-20` visual & 60 s FPS playtest | Manual `pnpm dev` playtest on 1920×1080 target hardware: toggle `V` (FP/TP on foot, combat, supersonic flight), `N` (Night/Day reflections), `R` (Rain/Dry puddles), `G` (Matrix/Natural) over 60 s | Smooth transitions, Neo casts FP street shadow and renders full body + coat in TP, civilians react to flight/gunfire, rolling 60 s median `>= 55 FPS` in HUD stats | Manual browser verification (not run in automated CI) | `pnpm dev` (manual) | Post-`S-08` |

*Baseline execution evidence carried forward:* Phase 1–2 `pnpm prerelease` passed at `e8d7c71` / `b557742` (`docs/specs/matrix-sandbox.md#L29`); Phase 2.1 checks above are planned until executed in `implement-change`.

---

## 8. Stop conditions

Stop and return to `plan-change` if:
1. Any §5 preflight `git grep` anchor count is not `:1`, or `HEAD` moved under a touched file.
2. Any `three@0.186.1` addon module path or constructor/property signature differs from §4–§5.
3. `EffectComposer` or `GTAOPass` emits WebGL framebuffer or shader errors under Playwright Chromium SwiftShader (`pnpm test:e2e`) that require changing the §4 pass architecture.
4. Any step requires adding an external npm dependency, loosening `tsconfig.json` / `biome.json`, or modifying an existing Phase 1–2 test assertion to pass.

---

## 9. Durable doc target

- [docs/specs/matrix-sandbox.md](../specs/matrix-sandbox.md) — `S-09` distills:
  - Behavioral homes: `src/camera.ts`, `src/postprocessing.ts`, and `src/characters/{materials,human-rig,asset-loader,civilians}.ts`.
  - Behavior: `R-16`–`R-20` and updated `R-02`/`R-03`/`R-11`.
  - Contracts: `raycastWorld` (`C-02`), `claimNearestCivilian` (`C-07`), `virtual:character-models` (`C-05`), and updated `src/config.ts` tuning table (`C-01`).
  - Invariants: single shadow-map pass per frame, MSAA-safe `OverlayCompositePass`, dual-cached sky-only `PMREMGenerator` maps, Neo shadow-only material isolation, and zero-404 `.glb` discovery.
  - Decisions: `D-01`–`D-06` with rationales.
- [docs/adr/0002-realism-rendering-and-characters.md](../adr/0002-realism-rendering-and-characters.md) — promoted to `Status: Accepted` in `S-09`.
- Delete `docs/plans/2026-12-16-phase-2-1-realism-tpp-daynight.md` once post-implementation `review-change` passes.
