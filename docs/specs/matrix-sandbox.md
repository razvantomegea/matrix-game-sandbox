# Matrix Sandbox — specification (Phase 1)

Durable behavior doc. Decision record: [ADR 0001](../adr/0001-architecture.md). Dependencies as locked in `pnpm-lock.yaml` (three 0.186.1, @types/three 0.186.0, vite 8.3.4, typescript 7.0.2, vitest 5.0.3, biome 2.6.10).

**Behavioral home:** `src/player.ts` (`updatePlayer`, a pure movement state machine). `src/collision.ts` is the world query beneath it; `src/config.ts` holds every tuning number; `src/main.ts` wires input → loop → timescale → player → fx/rain → render.

## Behavior

- **R-01 Start screen:** digital-rain canvas and JACK IN. Click requests Pointer Lock and resumes an `AudioContext`. Losing Pointer Lock pauses simulation, drops held keys and shows the screen again. No WebGL2 → "WebGL2 is required".
- **R-02 City:** `CITY.blocksX × CITY.blocksZ` blocks, seeded (mulberry32). Every footprint ≥ `CITY.minFootprint` m per axis. At most 3 building `InstancedMesh`es (glass / art-deco / brick). Canvas-generated textures only; no network requests besides Vite modules. The spawn intersection stays clear.
- **R-03 Atmosphere:** `FogExp2`, ACES tone mapping, one shadow-casting moon light following the player (200 m frustum, 2048 map, snapped to 2 m), hemisphere fill, one `LineSegments` rain recycled around the player, wet asphalt roughness map.
- **R-04 Ground:** WASD relative to yaw, Shift sprint, Space jump, gravity. Lands on street and rooftops. Vertical landing uses a swept check (`groundHeightAt(..., footY, prevFootY)`), so fast falls and dives never pass through roofs. Walls are resolved horizontally afterward.
- **R-05 Wall-run:** airborne + sprint + horizontal speed > `wallRunMinSpeed` + a face within `wallRunReach` on the left or right. Reduced gravity, camera roll, ends on timeout, wall lost, or Shift release. Space wall-jumps away.
- **R-06 Launch:** two non-repeat Space presses within `INPUT.doubleTapMs` in `ground` or `air` → `flying`, with a `launch` event (ring, dust, shake).
- **R-07 Flight:** no gravity; W/S along camera forward (with pitch), A/D strafe, Space ascend, **C** descend, velocity eases with `FLIGHT.accel`, idle bob. Double-tap Space exits (`ground` if on a surface, else `air`). Surface contact: downward speed > `diveImpactSpeed` → R-09; speed < `landSpeed` → `land` and `ground`; in between slides along the surface in `flying`.
- **R-08 Supersonic:** Shift in flight targets `superSpeed`, eases FOV to `superFov`, shows speed lines, banks with yaw rate clamped to `maxBank`. One `boom` per crossing of `boomSpeed`; re-arms below 80 % of it.
- **R-09 Dive-bomb:** `impact` event, crater decal (FIFO, max `FX.maxDecals`), shockwave ring, shake, mode `ground`. Phase 3 Agents react through the same event.
- **R-10 Bullet Time:** non-repeat Q / CapsLock toggles. World and player scales ease exponentially (time constant `TIME.easeSec`, real seconds) to `worldSlow` / `playerSlow`. Vignette follows. Bass drop on activation. Focus drains/refills only while unpaused; at 0 it switches off; activation refused below 0.1.
- **R-11 HUD:** crosshair, focus bar, static health bar, non-repeat H toggles the controls panel.
- **NF-01:** Chrome stable, 1080p, Iris Xe class GPU, 60 s supersonic flight → median ≥ 55 FPS and ≤ 3 building meshes. If FPS fails, reduce `RAIN.count`, then `CITY.blocks*`. **Status: manual run not yet performed.**

## Input rules

`event.repeat` is ignored for every discrete action (double-tap, Q, H). Space during `wallrun` wall-jumps, clears double-tap history, and never launches flight. The flight descent key is `C` because Chrome reserves Ctrl+W.

## State machine (`src/player.ts`)

`Mode = ground | air | wallrun | flying`. Transitions: `ground→air` (jump, walking off an edge) · `air→wallrun` · `wallrun→air` (timeout, wall lost, Shift released, Space) · `ground|air→flying` (doubleTap) · `flying→ground|air` (doubleTap, low-speed touchdown, dive impact) · `air→ground` (landing, emits `land`). `updatePlayer` applies `yawDelta`/`pitchDelta` (pitch clamped ±1.55 rad) before movement.

## Event contract (Phase 3 seam)

`GameEvent = { type: 'launch' | 'boom' | 'impact' | 'land'; pos: Vector3; strength: number }`. Strength: `launch` 1, `boom` 1, `impact` min(3, downSpeed / `diveImpactSpeed`), `land` min(1, downSpeed / `jumpVel`). `main.ts` forwards events to `fx.onEvent`.

## Invariants

- The 120 Hz fixed step with `maxFrameSec` 0.25 bounds work to 30 steps per frame.
- Lateral tunnelling: ≤ 2.5 m per step at 300 m/s against footprints ≥ 16 m.
- Vertical tunnelling: prevented by the swept `groundHeightAt`.

## Decisions

- **D-03** `WebGLRenderer` only; WebGPU would need shaders written twice.
- **D-04** Own AABB grid collision; Rapier's WASM is not needed until ragdolls.
- **D-05** Shadow camera follows the player (200 m, 2048): trades distant shadows for NF-01.
- **D-06** Gameplay logic is testable without WebGL.
- **D-10** Wall-jump beats double-tap; flight toggles only from ground, air, flying.
- **D-11** `C` descends instead of Ctrl.
- **D-12** Mid-speed flight contact slides; camera interpolates with `loop.alpha`; `minFootprint` 16; normalized event strength.

## Known limits

Draw-call count for the whole frame is not asserted; only the building mesh count is. Rendering, audio and Pointer Lock behavior are verified manually.
