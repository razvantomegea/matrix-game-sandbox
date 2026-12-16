# Matrix Sandbox — specification (Phase 1)

Durable behavior doc. Decision record: [ADR 0001](../adr/0001-architecture.md). Dependencies as locked in `pnpm-lock.yaml` (three 0.186.1, @types/three 0.186.0, vite 8.3.4, typescript 7.0.2, vitest 5.0.3, biome 2.6.10, @playwright/test 1.64.0).

**Behavioral home:** `src/player.ts` (`updatePlayer`, a pure movement state machine). `src/collision.ts` is the world query beneath it; `src/city-layout.ts` holds pure deterministic layout generation; `src/config.ts` holds gameplay tuning (purely visual constants stay beside their use); `src/main.ts` wires input → loop → timescale → player → fx/rain → render.

## Behavior

- **R-01 Start screen & startup failures:** digital-rain canvas (running only while `#start-screen` is visible, including the no-WebGL2 screen) and **JACK IN**. Clicking requests Pointer Lock and resumes an `AudioContext`. Gaining Pointer Lock clears any prior start message; rejection or `pointerlockerror` displays the refusal message. Losing Pointer Lock (Esc) pauses simulation, drops held keys, and shows the start screen again. No WebGL2 hides **JACK IN** and shows `"WebGL2 is required"`. Missing required DOM elements (`requireElement(id, ElementClass)`) or unavailable 2D canvas contexts (`get2dContext`) throw immediately at startup rather than rendering blank textures silently.
- **R-02 City:** `CITY.blocksX × CITY.blocksZ` blocks, seeded (`mulberry32`). Pure layout (`generateCityLayout`) runs before texture generation with the same PRNG stream. Every footprint is at least `CITY.minFootprint` m per axis; ground plane and asphalt texture repeat scale per axis, and downtown height falloff uses `max(CITY.blocksX, CITY.blocksZ)`. At most 3 building `InstancedMesh`es (glass / art-deco / brick). Rooftop props, streetlamps, and neon signs are instanced; all textures come from Canvas with no external asset requests. The spawn intersection at `(0, 0)` stays clear.
- **R-03 Atmosphere:** `FogExp2`, ACES tone mapping, one shadow-casting moon light following the player (200 m frustum, 2048 map, snapped to 2 m), hemisphere fill, one `LineSegments` rain recycled around the player, wet asphalt roughness map.
- **R-04 Ground:** WASD relative to yaw (`PLAYER.walkSpeed`), Shift sprint (`PLAYER.sprintSpeed`), Space jump (`PLAYER.jumpVel`), gravity (`PLAYER.gravity`). Lands on street and rooftops. Vertical landing uses a swept check (`groundHeightAt(..., footY, prevFootY)`), so fast falls and dives never pass through roofs. Horizontal walls are resolved afterward.
- **R-05 Wall-run:** starts when airborne, sprinting, horizontal speed > `PLAYER.wallRunMinSpeed`, and a building face is within `PLAYER.wallRunReach` on the left or right. Gravity scales by `PLAYER.wallRunGravityScale` and camera rolls toward `±PLAYER.wallRunRoll`. Every wall-run step (including the entry step) checks for ground landing (`wallrun→ground`, emitting `land`). Ends after `PLAYER.wallRunMaxTime` s, when the wall is lost, or when Shift is released. Pressing Space wall-jumps away, resets double-tap history, and takes priority over flight launch.
- **R-06 Launch:** two non-repeat Space presses within `INPUT.doubleTapMs` in `ground` or `air` switch to `flying` with upward impulse `max(vel.y, PLAYER.jumpVel)` and emit `launch` (ring, shared-geometry dust burst, shake). Launching preserves `boomArmed` rather than forcing it true.
- **R-07 Flight:** no gravity; W/S along 3D camera forward (including pitch), A/D strafe, Space ascend, **C** (`KeyC`) descend; velocity damps toward target with `FLIGHT.accel`; idle bob `±FLIGHT.bobAmp`. Double-tap Space exits flight (`ground` if on/within `1e-3` m of a surface, else `air`) and consumes `jump` on that step so exiting on a surface leaves the player standing there without jumping. Surface contact resolves before walls: downward speed > `FLIGHT.diveImpactSpeed` triggers R-09 dive-bomb (`ground`); speed < `FLIGHT.landSpeed` lands gently (`ground`, emitting `land`); speeds in between zero downward `vel.y` and slide in `flying`. Horizontal wall contact in `flying` derives the contact normal from the push-out vector and removes only the velocity component going into the wall (preserving sideways slide and preventing pinned `boom`).
- **R-08 Supersonic:** Shift in flight targets `FLIGHT.superSpeed`, damps FOV toward `CAMERA.superFov`, shows speed lines, and damps camera roll toward unclamped `yawRate * FLIGHT.bankGain` before clamping the result to `±FLIGHT.maxBank` (giving consistent bank across 30, 60, and 120 FPS). Crossing `FLIGHT.boomSpeed` after wall resolution while `boomArmed` emits one `boom` with unit flight direction `dir`, spawning a cone aligned with `dir` whose scale grows from `2` to `8` and whose centre tracks `eyePos + dir * (scale + 2)` (open base 2 m ahead). `boomArmed` re-arms only once speed drops below `FLIGHT.boomSpeed * FLIGHT.boomRearmRatio` (`80 %`), including across flight exit and relaunch.
- **R-09 Dive-bomb:** `impact` event, crater decal (FIFO, max `FX.maxDecals`), shockwave ring, dust burst, camera shake, mode `ground`. Phase 3 Agents react through the same event seam.
- **R-10 Bullet Time:** non-repeat `Q` or `CapsLock` toggles. World and player scales ease exponentially (time constant `TIME.easeSec` real seconds) to `TIME.worldSlow` / `TIME.playerSlow`. Vignette follows. Synthesized bass drop plays on activation. Focus drains at `TIME.drainPerSec` and refills at `TIME.refillPerSec` only while unpaused; at `0` it switches off; activation is refused when `focus < TIME.minFocus`.
- **R-11 HUD & frame loop:** crosshair, focus bar, static health bar, non-repeat `H` toggles the controls panel. `main.ts` caps frame delta once at `LOOP.maxFrameSec` for focus, fixed-step simulation, and FX; dev FPS statistics use uncapped frame times over a rolling 60 s window of unpaused frames, refreshed once per second and restarted on resume.
- **NF-01:** Chrome stable, 1920×1080, Intel Iris Xe class GPU, default config, 60 s of supersonic flight back and forth along the street at `z = 0` between the city edges → rolling 60 s median ≥ 55 FPS and ≤ 3 building `InstancedMesh`es. If FPS fails, reduce `RAIN.count`, then `CITY.blocks*`. **Measured result:** automated check confirms ≤ 3 building `InstancedMesh`es (`city.test.ts`); the 60 s interactive Chrome/Iris Xe FPS measurement was not run in the headless CLI environment and remains pending manual hardware verification.

## Input rules

`event.repeat` is ignored for discrete actions (double-tap, `Q`/`CapsLock`, `H`). Space during `wallrun` wall-jumps, clears double-tap history, and never launches flight. Double-tap Space exiting flight consumes `jump` on that step. Flight descent uses `C` (`KeyC`) so `W + C` never triggers Chrome's `Ctrl+W`.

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

## Event contract (Phase 3 seam)

```ts
export type GameEvent =
  | { type: 'launch' | 'impact' | 'land'; pos: Vector3; strength: number }
  | { type: 'boom'; pos: Vector3; strength: number; dir: Vector3 };
```

Strength values: `launch = 1`, `boom = 1` (`dir` = unit velocity at crossing), `impact = min(3, downSpeed / FLIGHT.diveImpactSpeed)`, `land = min(1, max(0, downSpeed) / PLAYER.jumpVel)`. `main.ts` forwards events to `fx.onEvent`, which checks exhaustiveness with `never`.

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

## Invariants

- The 120 Hz fixed step with `LOOP.maxFrameSec = 0.25` bounds simulation work to at most 30 steps per frame and caps focus drain and FX aging on long tab-switch gaps.
- Lateral tunnelling: ≤ 2.5 m per step at ≤ 300 m/s against footprints ≥ 16 m.
- Vertical tunnelling: prevented by swept `groundHeightAt` running before horizontal `resolveCollisions`.
- Wall contact removal applies only in `flying`, so angled airborne approaches to wall-runs are unaffected.

## Decisions

- **WebGL2 only:** WebGPU would duplicate custom shaders.
- **Own AABB grid collision:** avoids Rapier WASM until ragdolls.
- **Following shadow camera (200 m, 2048):** trades distant shadows for NF-01 frame budget.
- **Headless gameplay & layout tests:** `player`, `collision`, `loop`, `timescale`, `input`, and `city-layout` run in Vitest (`vitest run src`) without WebGL or DOM canvas, keeping `pnpm check` fast.
- **Browser smoke tests:** `e2e/smoke.spec.ts` runs Playwright Chromium (SwiftShader WebGL2) against the built `dist/` bundle (`vite preview`) via `pnpm test:e2e` and `pnpm prerelease`, verifying WebGL2 boot (zero `pageerror` / `console.error`, zero external network requests), the no-WebGL2 fallback, and the Pointer Lock refusal message.
- **Wall-jump priority & flight exit consumption:** wall-jump wins in `wallrun` and clears double-tap history; double-tap flight exit consumes `jump`.
- **Post-ease bank clamp:** clamping `roll` after damping toward unclamped `yawRate * bankGain` keeps bank angle independent of render FPS.
- **Flying-only wall velocity projection & persistent `boomArmed`:** prevents wall-pinned sonic booms and relaunch double-booms without altering `air→wallrun` approaches.
- **Travelling directional boom cone:** `boom` carries unit `dir`, and `fx.update` positions the cone ahead of the interpolated `eyePos`.
- **Fail-fast startup:** missing required DOM elements or 2D canvas contexts throw immediately at startup.

## Known limits

Whole-frame draw-call count is displayed in dev stats rather than asserted in unit tests; only building `InstancedMesh` count (≤ 3) is asserted automatically. Automated browser smoke tests (`e2e/smoke.spec.ts`) verify WebGL2 boot, zero external requests, no-WebGL2 fallback, and Pointer Lock refusal UI, while visual fidelity, real Pointer Lock gameplay, audio playback, and the 60 s NF-01 FPS median require manual browser verification on target hardware.
