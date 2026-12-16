# Matrix Sandbox — Phase 1 plan

L3 · **ACCEPTED** (engineer-accepted 2026-12-16 with rev 2 decisions D-10..D-12) · rev 2 · baseline: greenfield, no repo yet (`Projects/matrix-sandbox/` contains only this plan and ADR), 2026-12-16 · Durable doc: `docs/specs/matrix-sandbox.md` (new) · ADR: [0001](../adr/0001-architecture.md)

# Part A — Why

## 1. Outcome, scope, risks

A desktop player opens the page, clicks **JACK IN**, and moves first-person through a rainy, procedurally generated night-time Manhattan. On the ground they can run, sprint, super-jump and wall-run. Double-tapping Space launches them into 3D flight, including supersonic speed and dive-bomb craters. Bullet Time slows the world while Neo moves faster than it. Phase 1 has no combat and no Agents.

**Requirements**
- **R-01 Start screen:** a canvas with falling green glyphs and a **JACK IN** button. Clicking it requests Pointer Lock and resumes an `AudioContext`. Losing Pointer Lock (Esc) pauses the simulation and shows the screen again.
- **R-02 City:** a procedural grid of `CITY.blocksX × CITY.blocksZ` blocks, where every building footprint is at least `CITY.minFootprint` m on each horizontal axis. Each building is placed through an `InstancedMesh` (at most 3 `InstancedMesh` objects for buildings, one per archetype: glass / art-deco / brick). Rooftop props (HVAC, water tower, antenna) are also instanced. Streetlamps are instanced, and a few signs are emissive. All textures come from Canvas: windows, wet asphalt, concrete. No network requests apart from the Vite modules.
- **R-03 Atmosphere:** `FogExp2` with a green tint, ACES tone mapping, one shadow-casting directional "moon" light, a hemisphere fill light, rain drawn as a single `LineSegments` that is recycled around the camera, and an asphalt roughness map that reads as wet.
- **R-04 Ground movement:** WASD relative to camera yaw at `PLAYER.walkSpeed`, Shift sprints at `PLAYER.sprintSpeed`, Space jumps with `PLAYER.jumpVel`, gravity is `PLAYER.gravity`. The player lands on the street (y=0) and on rooftops (including high-speed falls via swept vertical check), and can't pass through building walls.
- **R-05 Wall-run:** starts when the player is airborne, sprinting, moving horizontally faster than `PLAYER.wallRunMinSpeed`, and has a building face within `PLAYER.wallRunReach` on their left or right. During a wall-run gravity is multiplied by `PLAYER.wallRunGravityScale`, and the camera rolls ±`PLAYER.wallRunRoll` rad. It ends after `PLAYER.wallRunMaxTime` s, when the wall is lost, or when Shift is released. Pressing Space during a wall-run jumps away from the wall (taking priority over double-tap flight launch and resetting the double-tap timer).
- **R-06 Flight launch:** two non-repeat Space presses within `INPUT.doubleTapMs` (default 280 ms) while in `ground` or `air` switch to `flying`. This adds an upward impulse and spawns an FX ring at the launch point. Camera shake starts with amplitude `FX.launchShake`, and there's a dust burst.
- **R-07 Flight:** no gravity. W/S move along the camera forward vector (including pitch), A/D strafe, Space ascends, `C` (`KeyC`) descends. Velocity eases toward the target with `FLIGHT.accel`. While idle the camera bobs by ±`FLIGHT.bobAmp`. Double-tapping Space again exits flight (`ground` if resting on a surface, else `air`). Touching a horizontal surface in flight resolves by speed: downward speed above `FLIGHT.diveImpactSpeed` triggers R-09 dive-bomb (`ground`); total speed below `FLIGHT.landSpeed` lands gently (`ground`, emitting `land`); speeds in between clamp `pos.y` to the surface and zero downward `vel.y`, sliding in `flying`.
- **R-08 Supersonic:** holding Shift in flight raises the target speed to `FLIGHT.superSpeed` and eases FOV toward `CAMERA.superFov`. Speed lines (a screen-space overlay) appear, and the camera banks in proportion to the yaw rate (`yawDelta / dt`), clamped to ±`FLIGHT.maxBank`. Crossing `FLIGHT.boomSpeed` spawns one sonic-boom cone, which can only re-trigger after speed drops below 80 % of `boomSpeed`.
- **R-09 Dive-bomb:** a flying player who hits a horizontal surface with downward speed above `FLIGHT.diveImpactSpeed` creates a crater decal (a canvas texture on a plane, at most `FX.maxDecals`, oldest removed first), a shockwave ring and camera shake, then switches to `ground`. Phase 1 records the impact as an event (C-04) so Phase 3 Agents can react to it with knockback.
- **R-10 Bullet Time:** non-repeat `Q` or `CapsLock` toggles it. The world scale eases exponentially toward `TIME.worldSlow` (0.15) and the player scale toward `TIME.playerSlow` (0.45) with time constant `TIME.easeSec` *real* seconds. A radial vignette's opacity follows the effect. A synthesized bass drop plays when it turns on; this is the only audio in Phase 1, and pitch-shifting of other sounds waits for Phase 3. While unpaused, a focus bar drains at `TIME.drainPerSec` and refills at `TIME.refillPerSec` (paused frames do not tick timescale or drain focus). When focus reaches 0, Bullet Time turns off on its own.
- **R-11 HUD:** crosshair, focus bar, a health bar that's static in Phase 1, and non-repeat `H` to show or hide a controls overlay.

**Preserve:** nothing (greenfield).

**Non-goals:** combat, Agents, Code Vision (V), bullets, Web Audio SFX other than the R-10 bass drop, mobile/touch, WebGPU, post-processing (bloom), Rapier, `.glb` assets.

**Non-functional scenario (NF-01):** Chrome stable, 1920×1080, mid-range laptop GPU (Intel Iris Xe class or better), default config, supersonic flight across the whole city for 60 s → the stats panel shows a median of at least 55 FPS and the city scene graph uses 3 or fewer building `InstancedMesh` objects. If FPS fails, the first thing to reduce is `RAIN.count`, then `CITY.blocks*`; the trade-off is visual density. A manual check is enough for FPS; building mesh count is also covered by automated test.

**Risks / rollout:** a local, reversible greenfield project, so no rollout is needed. The one real risk is the performance cost of shadows: shadows only follow a frustum around the player (D-05).

## 2. Before → after

**Before:** no game exists.

**After, traced:** the player is sprinting north (`-Z`, `yaw = 0`) at 16 m/s at `x = 0.4` past a 120 m tower `[1, 17] × [-30, 30]` whose west face (`x = 1`, outward normal `(-1, 0, 0)`) is 0.6 m to their right, and presses Space.
`input.ts#onKeyDown` (ignoring `event.repeat`) records Space at t=10.00 → `main.ts#frame` → `loop.ts#advance` runs `fixedDt = 1/120` for each accumulated slice, snapshotting previous `PlayerState` for `loop.alpha` camera interpolation, with `dt * timeScale.player` for the player and `dt * timeScale.world` for rain and FX → `player.ts#updatePlayer(state, intent, world, dt, emit)`. Mode `ground` + jump intent → `vel.y = jumpVel` and mode becomes `air`. On the next steps, `collision.ts#nearestWall(pos, reach)` returns the west face at a distance of 0.6 m (`normal (-1, 0, 0)`), which is ≤ `wallRunReach`. Sprint is held and horizontal speed is above the minimum, so mode becomes `wallrun` with `wallSide = +1` (wall on right), the camera rolls toward `+0.12` rad and gravity is scaled. Space at t=10.20 during `wallrun` executes a wall-jump away from the wall (`mode` becomes `air`) and resets the double-tap timer (D-10). Pressing Space twice in `air` at t=10.35 and t=10.50 (150 ms apart, within `doubleTapMs`): `input.ts` sets `doubleTap = true` → mode becomes `flying` and C-04 emits `{type:'launch', pos, strength:1}` → `fx.ts` spawns the ring, dust and shake.

**Failure paths**
- WebGL2 unavailable → `main.ts` replaces the start screen with the text "WebGL2 is required", and nothing else runs.
- Pointer Lock refused or exited → `paused=true`, the loop keeps rendering but skips both `timescale.tick` and simulation `step` (focus does not drain), and the start screen is shown again.
- Tab hidden, causing a large frame gap → the accumulator is capped at `LOOP.maxFrameSec` (0.25 s) so the simulation can't spiral.
- Tunnelling and overlap → lateral tunnelling is prevented by the 120 Hz step combined with `FLIGHT.superSpeed` ≤ 300 m/s (at most 2.5 m per step against building footprints ≥ `CITY.minFootprint` = 16 m) plus `resolveCollisions` pushing out along the axis of least horizontal penetration. Vertical roof fall-through at high fall/dive speeds is prevented by `groundHeightAt` sweeping `[footY, prevFootY]` before horizontal wall resolution runs.

**Behavioral home:** `src/player.ts`. It holds the pure movement state machine `updatePlayer`: ground, air, wall-run, flying, supersonic and dive. Other files you need: `collision.ts` (the world query), `config.ts` (numbers), `main.ts` (wiring).

## 3. Decisions

- **D-01 (Q1, user-confirmed):** a Vite project in `Projects/matrix-sandbox/`, with one ES module per concern.
- **D-02 (Q2, user-confirmed):** TypeScript with `strict: true`.
- **D-03 (Q3, user-confirmed):** `WebGLRenderer` only. Rejected alternative: `WebGPURenderer` with TSL, which would mean writing the shaders twice.
- **D-04 (Q4, user-confirmed):** we write our own AABB collision on a uniform grid. Rejected alternative: Rapier, which brings a big WASM dependency we don't need until ragdolls.
- **D-05 (delegated):** the shadow camera follows the player with a 200 m frustum and a 2048 map. This trades away distant shadows to stay within NF-01.
- **D-06 (delegated):** gameplay logic in `player.ts`, `loop.ts`, `timescale.ts`, `collision.ts`, `city.ts` data generation and `input.ts` is testable in Vitest without WebGL.
- **D-07 (Q6, user-confirmed, rev 2 S7 fix):** `pnpm check` = `tsc --noEmit && biome check . && vitest run --passWithNoTests`.
- **D-08 (delegated):** Biome handles lint and format: one dependency, the same tool as `ea-sync`.
- **D-09 (Q7):** Phases 2 and 3 get separate plans after you sign off on Phase 1.
- **D-10 (rev 2 S2, user-confirmed):** Wall-jump takes priority during `wallrun` and resets the double-tap timer; double-tap Space toggles flight only from `ground`, `air`, or `flying`.
- **D-11 (rev 2 S4, user-confirmed):** Flight descent uses `C` (`KeyC`) instead of `Ctrl` so forward descent (`W + C`) never triggers Chrome's `Ctrl+W` tab close.
- **D-12 (rev 2 S8/T2/T3, user-confirmed):** Mid-speed (`6..60` m/s) flight surface contact slides along the surface in `flying`; `main.ts` interpolates the camera with `loop.alpha`; `CITY.minFootprint = 16` guarantees ≥ 16 m building thickness; `GameEvent.strength` is normalized per event type; ADR-0001 matches NF-01 (`≥ 55 FPS` median).

### OPEN QUESTIONS
None.

## 4. Contracts

**C-01 `src/config.ts` (new):** exported `as const` objects `LOOP {fixedDt:1/120, maxFrameSec:0.25}`, `INPUT {doubleTapMs:280, mouseSens:0.002}`, `PLAYER {walkSpeed:7, sprintSpeed:16, jumpVel:14, gravity:30, eyeHeight:1.7, radius:0.4, wallRunMinSpeed:9, wallRunReach:0.8, wallRunGravityScale:0.15, wallRunRoll:0.12, wallRunMaxTime:1.6}`, `FLIGHT {speed:40, superSpeed:220, boomSpeed:150, accel:4, landSpeed:6, diveImpactSpeed:60, maxBank:0.5, bobAmp:0.15}`, `CAMERA {fov:75, superFov:100}`, `TIME {worldSlow:0.15, playerSlow:0.45, easeSec:0.35, drainPerSec:0.12, refillPerSec:0.06}`, `CITY {blocksX:20, blocksZ:20, blockSize:60, streetWidth:20, minFootprint:16, minH:30, maxH:260, seed:1999}`, `RAIN {count:10000, area:120}`, `FOG {color:0x0a140c, density:0.0045}`, `FX {launchShake:0.6, maxDecals:16}`.

**C-02 `src/collision.ts` (new):**
```ts
export interface Box { minX:number; minZ:number; maxX:number; maxZ:number; height:number }
export interface World { boxes: Box[]; cell: number; grid: Map<string, number[]> }
export function buildWorld(boxes: Box[], cell: number): World
export function groundHeightAt(w: World, x: number, z: number, footY: number, prevFootY?: number): number // highest top <= max(footY + 0.5, prevFootY ?? footY), else 0
export function resolveCollisions(w: World, pos: Vector3, radius: number): Vector3     // pushes out of the side faces of boxes taller than pos.y
export function nearestWall(w: World, pos: Vector3, reach: number): { normal: Vector3; dist: number } | null
```

**C-03 `src/player.ts` (new):**
```ts
export type Mode = 'ground' | 'air' | 'wallrun' | 'flying'
export interface PlayerState { pos:Vector3; vel:Vector3; yaw:number; pitch:number; roll:number; mode:Mode; wallSide:-1|0|1; wallTime:number; boomArmed:boolean; fov:number }
export interface Intent { move:{x:number;z:number}; yawDelta:number; pitchDelta:number; sprint:boolean; jump:boolean; doubleTap:boolean; ascend:boolean; descend:boolean }
export function updatePlayer(s: PlayerState, i: Intent, w: World, dt: number, emit: (e: GameEvent) => void): void
```
Look & transitions: `updatePlayer` applies `s.yaw += i.yawDelta` and clamps `s.pitch` to `±1.55` rad each step, resolving vertical landing (`groundHeightAt` with `prevFootY`) before horizontal `resolveCollisions`. Transitions: `ground→air` (jump, or walking off an edge) · `air→wallrun` (R-05) · `wallrun→air` (timeout / wall lost / Shift released / Space wall-jump; `doubleTap` ignored in `wallrun`) · `ground|air→flying` (`doubleTap`) · `flying→ground|air` (`doubleTap` → `ground` on surface else `air`; low-speed `< landSpeed` touchdown → `ground` + `land`; downward `> diveImpactSpeed` → `ground` + `impact`; mid-speed surface contact slides in `flying`) · `air→ground` (landing + `land`).

**C-04 events (`src/player.ts`):** `type GameEvent = {type:'launch'|'boom'|'impact'|'land'; pos:Vector3; strength:number}`. Strength values: `launch = 1`, `boom = 1`, `impact = Math.min(3, downSpeed / FLIGHT.diveImpactSpeed)` (≥ 1), `land = Math.min(1, downSpeed / PLAYER.jumpVel)`. `main.ts` passes them to `fx.ts#onEvent`. Phase 3 Agents will subscribe through the same function.

**C-05 `src/timescale.ts` (new):** `createTimeScale()` → `{world:number; player:number; active:boolean; focus:number}`; `toggle(t)`; `tick(t, realDt)`. Easing is exponential toward the target with time constant `easeSec`. Toggling on is refused when `focus < 0.1`. `main.ts` calls `tick` only when unpaused.

**C-06 `src/loop.ts` (new):** `createLoop(stepFn:(dt)=>void, fixedDt, maxFrame)` → `{advance(realDt): number /*steps run*/ , alpha:number}`. `main.ts` uses `alpha` (`0..1`) to interpolate the rendered camera between the previous step's `PlayerState` and the current `PlayerState`.

**C-07 `src/input.ts` (new):** `isDoubleTap(prevMs:number|null, nowMs:number, windowMs:number): boolean` (pure), plus an input controller that ignores `event.repeat`, tracks held keys (`WASD`, `Shift`, `Space`, `KeyC`), accumulates Pointer Lock mouse deltas (`yawDelta`, `pitchDelta`), dispatches non-repeat `Q`/`CapsLock` and `H` callbacks, resets double-tap history when Space is pressed during `wallrun`, and builds a step `Intent`.

# Part B — Do

## 5. Baseline and preflight
- Baseline: an empty directory apart from `docs/`. Anchors: every file is `new file`.
- Node ≥ 20 and pnpm are available (`node -v`, `pnpm -v`). If either is missing, stop and ask.
- Dependencies (pinned in S-01; the exact versions are recorded from the lockfile into the spec): `three` ≥ 0.171, `@types/three` matching it, `vite`, `typescript`, `vitest`, `@biomejs/biome`. Every Three.js API used (`InstancedMesh`, `CanvasTexture`, `FogExp2`, `ACESFilmicToneMapping`; `PointerLockControls` is **not** used, our own yaw/pitch is) gets checked against the installed `node_modules/@types/three` in S-01. A mismatch is a stop condition.
- Pre-existing failures: none (greenfield).

## 6. Steps

| Step | Purpose · Files | Edit | Check |
|---|---|---|---|
| **S-01** · D-01,02,07,08 | Scaffold · `package.json`, `tsconfig.json` (strict), `biome.json`, `vite.config.ts`, `index.html`, `src/main.ts` stub | Scripts: `dev`, `build`, `check` = D-07 (`tsc --noEmit && biome check . && vitest run --passWithNoTests`). Install the deps from §5. | `pnpm check` passes; `pnpm build` succeeds |
| **S-02** · C-06 | Fixed-step loop · `src/loop.ts`, `src/loop.test.ts` | Accumulate `min(realDt, maxFrame)`; while acc ≥ fixedDt, run step. `alpha = acc/fixedDt` | Tests: 0.05 s → 6 steps at 1/120; 1.0 s → capped at 30 steps; 0.004 s → 0 steps, alpha≈0.48 |
| **S-03** · C-05, R-10 | Bullet Time scale · `src/timescale.ts` + test | Per C-05, including drain, refill, auto-off and refusal | Tests: after 2 s of real time, active → world≈0.15 ±0.01 and player≈0.45; focus drains to 0 → active=false; toggling with focus 0.05 is refused |
| **S-04** · C-07, R-06, D-10, D-11 | Input & double-tap · `src/input.ts` + test | Pure `isDoubleTap` plus controller: ignore `event.repeat`, `KeyC` for `descend`, mouse deltas, `wallrun` resets double-tap | Tests: 200 ms → true; 300 ms → false; null prev → false; `repeat: true` ignored for double-tap & toggles; Space in `wallrun` wall-jumps and clears double-tap; `KeyC` sets `descend` |
| **S-05** · C-02 | Swept collision · `src/collision.ts` + test | Grid hash `floor(x/cell),floor(z/cell)`; queries check 3×3 cells; `groundHeightAt` sweeps `[footY, prevFootY]` | Tests: 10×10×50 box, foot at y=50 → ground 50; swept step from y=51 to y=48.5 (220 m/s) → ground 50; beside it → 0; pos inside side face → pushed out by ≥ radius; nearestWall at 0.6 m → dist 0.6, normal (−1,0,0); 2 m gap → null |
| **S-06** · C-03, C-04, R-04..09 | Movement state machine · `src/player.ts` + test | Branch-complete per R-04…R-09, yaw/pitch look, wall-jump priority, mid-speed flight slide, swept roof landing | Tests: jump apex ≈ 3.27 m ±0.1; wall-run starts in §2 north-sprint scenario and Space wall-jumps without launching flight; wall-run ends after 1.6 s; doubleTap → flying + `launch`; supersonic over boomSpeed emits `boom` once until re-armed; diving at 80 m/s and 220 m/s onto a 50 m roof → `impact`, mode `ground`, y=50; mid-speed flight contact slides in `flying`; yawDelta banks camera in flight; walking into a wall → clamped |
| **S-07** · R-02, T1 | City · `src/city.ts` + test | Seeded PRNG (mulberry32, `CITY.seed`); footprints ≥ `CITY.minFootprint`; three canvas textures (512²): windows, wet asphalt, concrete; `InstancedMesh` per archetype (≤ 3), rooftop props, lamps. Returns `{group, boxes, buildingMeshCount}` | Automated test: every box width/depth ≥ `CITY.minFootprint` (16 m) and building `InstancedMesh` count ≤ 3; DevTools Network has no external image/audio requests |
| **S-08** · R-03, D-05 | Atmosphere · `src/atmosphere.ts` | Fog, lights, following shadow camera, rain (`RAIN.count` segments wrapped within `RAIN.area` around the camera, falling at world-scaled dt) | `pnpm check` passes; manual: rain slows in Bullet Time and shadows follow the player |
| **S-09** · R-06,08,09,10 | FX · `src/fx.ts` | `onEvent`: ring (expanding torus, 0.6 s), shake (decaying noise offset scaled by `strength`), dust (`Points` burst), boom cone, crater decal (FIFO up to `maxDecals`), landing kick; speed-line canvas overlay; vignette div; bass drop (oscillator 55→30 Hz plus lowpass noise, 1.2 s) | Unit/FIFO check + manual: each event shows; 20 dives → 16 decals remain |
| **S-10** · R-01, R-11 | Start screen + HUD · `index.html`, `src/hud.ts` | Digital-rain canvas, JACK IN → `requestPointerLock` + `audioCtx.resume()`; HUD DOM; non-repeat H toggles controls overlay listing `C` for descend; no-WebGL2 message | `pnpm check` passes; Esc pauses without draining focus and shows start screen; H toggles overlay |
| **S-11** · all, T2 | Wiring · `src/main.ts` | Renderer (ACES, sRGB, shadows), camera interpolated between prev/curr `PlayerState` via `loop.alpha` (eye height, roll, fov, shake), unpaused-only `timescale.tick` + `loop.advance` → input → player → fx/rain → render; stats overlay in dev | `pnpm check` and `pnpm build` pass; manual NF-01 run |
| **S-12** · §9 | Distil · `docs/specs/matrix-sandbox.md`, `README.md` | Create durable spec from §9; README lists controls and `pnpm dev`/`pnpm check` | Durable doc exists; `pnpm check` output is shown |

## 7. Verification matrix

| R | Scenario | Expected | Where | Command | Step |
|---|---|---|---|---|---|
| C-06 | dt 0.05 / 1.0 / 0.004 | 6 / 30 / 0 steps, alpha≈0.48 | `loop.test.ts` | `pnpm check` | S-02 |
| R-10 | ease, drain, refuse | per S-03 | `timescale.test.ts` | `pnpm check` | S-03 |
| R-06, D-10, D-11 | 200 / 300 ms, repeat ignored, wallrun reset, KeyC | per S-04 | `input.test.ts` | `pnpm check` | S-04 |
| R-04, S1 | wall penetration, swept roof landing up to 220 m/s | clamped / y=top | `collision.test.ts`, `player.test.ts` | `pnpm check` | S-05,06 |
| R-05,07,08,09 | wall-jump priority, flight slide, boom, 80 & 220 m/s dive, bank | per S-06 | `player.test.ts` | `pnpm check` | S-06 |
| R-02, T1 | footprints ≥ 16 m, ≤ 3 building `InstancedMesh`es | pass | `city.test.ts` | `pnpm check` | S-07 |
| NF-01 | 60 s supersonic at 1080p | median ≥ 55 FPS | manual, stats | `pnpm dev` | S-11 |
| R-01 | Esc pauses (no focus drain) / no WebGL2 | pause / message | manual | `pnpm dev` | S-10 |

All gameplay tests use real `three` math and an in-memory `World`. Browser keyboard/mouse tests dispatch synthetic events on an isolated target without mocking the unit under test.

## 8. Stop conditions
The standard ones: a Three.js API signature differs from the installed types; NF-01 still fails after both reductions; any step needs a product decision this plan doesn't make (for example new controls or new modes).

## 9. Durable doc target
`docs/specs/matrix-sandbox.md` (new): R-01…R-11 as behavior, NF-01, the C-01 tuning table, the C-03 state machine and its transitions, the C-04 event contract (the Phase 3 seam), behavioral home = `player.ts`, and decisions D-03…D-06 and D-10…D-12 with their reasons. Delete this plan after post-implementation review passes.
