# Matrix Sandbox — specification (Phases 1–2)

Durable behavior doc. Decision record: [ADR 0001](../adr/0001-architecture.md). Dependencies as locked in `pnpm-lock.yaml` (three 0.186.1, @types/three 0.186.0, vite 8.3.4, typescript 7.0.2, vitest 5.0.3, biome 2.6.10, @playwright/test 1.64.0).

**Behavioral homes:**
- Movement: `src/player.ts` (`updatePlayer`, pure movement state machine) over `src/collision.ts` (world AABB grid query).
- Combat: `src/combat.ts` (`updateCombat`, `tickHitStop`, `evaluateIncomingHit`, `sweepMeleeHit`, temporary street `DummyState`; pure martial arts, parry, hit-stop, and health state machine with no Three.js meshes, Web Audio, or bullet physics).
- Projectiles: `src/projectiles.ts` (`updateProjectiles`, pure pooled projectile simulation) synced to `src/projectile-fx.ts` (instanced bullets, pooled concentric shockwave ripples, temporary dummy mesh).
- First-person rig & audio: `src/rig.ts` (`createFirstPersonRig`, overlay `Scene` + `PerspectiveCamera`) and `src/audio.ts` (`createSoundEngine`, 100 % procedural Web Audio synthesis).
- Layout, config & wiring: `src/city-layout.ts` holds pure deterministic layout generation; `src/config.ts` holds gameplay tuning (purely visual constants stay beside their use); `src/main.ts` wires input → hit-stop gate → timescale → loop (player, combat, dummy, projectiles) → fx/rain/rig/audio → two-pass render.

## Behavior

- **R-01 Start screen & startup failures:** digital-rain canvas (running only while `#start-screen` is visible, including the no-WebGL2 screen) and **JACK IN**. Clicking requests Pointer Lock and creates/resumes `SoundEngine` (`AudioContext`). Gaining Pointer Lock clears any prior start message; rejection or `pointerlockerror` displays the refusal message. Losing Pointer Lock (Esc) pauses simulation, drops held keys and mouse buttons, silences continuous audio loops, and shows the start screen again. No WebGL2 hides **JACK IN** and shows `"WebGL2 is required"`. Missing required DOM elements (`requireElement(id, ElementClass)`) or unavailable 2D canvas contexts (`get2dContext`) throw immediately at startup rather than rendering blank textures silently.
- **R-02 City:** `CITY.blocksX × CITY.blocksZ` blocks, seeded (`mulberry32`). Pure layout (`generateCityLayout`) runs before texture generation with the same PRNG stream. Every footprint is at least `CITY.minFootprint` m per axis; ground plane and asphalt texture repeat scale per axis, and downtown height falloff uses `max(CITY.blocksX, CITY.blocksZ)`. At most 3 building `InstancedMesh`es (glass / art-deco / brick). Rooftop props, streetlamps, and neon signs are instanced; all textures come from Canvas with no external asset requests. The spawn intersection at `(0, 0)` stays clear.
- **R-03 Atmosphere:** `FogExp2`, ACES tone mapping, one shadow-casting moon light following the player (200 m frustum, 2048 map, snapped to 2 m), hemisphere fill, one `LineSegments` rain recycled around the player, wet asphalt roughness map.
- **R-04 Ground:** WASD relative to yaw (`PLAYER.walkSpeed`), Shift sprint (`PLAYER.sprintSpeed`), Space jump (`PLAYER.jumpVel`), gravity (`PLAYER.gravity`). Lands on street and rooftops. Vertical landing uses a swept check (`groundHeightAt(..., footY, prevFootY)`), so fast falls and dives never pass through roofs. Horizontal walls are resolved afterward.
- **R-05 Wall-run:** starts when airborne, sprinting, horizontal speed > `PLAYER.wallRunMinSpeed`, and a building face is within `PLAYER.wallRunReach` on the left or right. Gravity scales by `PLAYER.wallRunGravityScale` and camera rolls toward `±PLAYER.wallRunRoll`. Every wall-run step (including the entry step) checks for ground landing (`wallrun→ground`, emitting `land`). Ends after `PLAYER.wallRunMaxTime` s, when the wall is lost, or when Shift is released. Pressing Space wall-jumps away, resets double-tap history, and takes priority over flight launch.
- **R-06 Launch:** two non-repeat Space presses within `INPUT.doubleTapMs` in `ground` or `air` switch to `flying` with upward impulse `max(vel.y, PLAYER.jumpVel)` and emit `launch` (ring, shared-geometry dust burst, shake). Launching preserves `boomArmed` rather than forcing it true.
- **R-07 Flight:** no gravity; W/S along 3D camera forward (including pitch), A/D strafe, Space ascend, **C** (`KeyC`) descend; velocity damps toward target with `FLIGHT.accel`; idle bob `±FLIGHT.bobAmp`. Double-tap Space exits flight (`ground` if on/within `1e-3` m of a surface, else `air`) and consumes `jump` on that step so exiting on a surface leaves the player standing there without jumping. Surface contact resolves before walls: downward speed > `FLIGHT.diveImpactSpeed` triggers R-09 dive-bomb (`ground`); speed < `FLIGHT.landSpeed` lands gently (`ground`, emitting `land`); speeds in between zero downward `vel.y` and slide in `flying`. Horizontal wall contact in `flying` derives the contact normal from the push-out vector and removes only the velocity component going into the wall (preserving sideways slide and preventing pinned `boom`).
- **R-08 Supersonic:** Shift in flight targets `FLIGHT.superSpeed`, damps FOV toward `CAMERA.superFov`, shows speed lines, and damps camera roll toward unclamped `yawRate * FLIGHT.bankGain` before clamping the result to `±FLIGHT.maxBank` (giving consistent bank across 30, 60, and 120 FPS). Crossing `FLIGHT.boomSpeed` after wall resolution while `boomArmed` emits one `boom` with unit flight direction `dir`, spawning a cone aligned with `dir` whose scale grows from `2` to `8` and whose centre tracks `eyePos + dir * (scale + 2)` (open base 2 m ahead). `boomArmed` re-arms only once speed drops below `FLIGHT.boomSpeed * FLIGHT.boomRearmRatio` (`80 %`), including across flight exit and relaunch.
- **R-09 Dive-bomb:** `impact` event, crater decal (FIFO, max `FX.maxDecals`), shockwave ring, dust burst, camera shake, mode `ground`. Phase 3 Agents react through the same event seam.
- **R-10 Bullet Time:** non-repeat `Q` or `CapsLock` toggles. World and player scales ease exponentially (time constant `TIME.easeSec` real seconds) to `TIME.worldSlow` / `TIME.playerSlow`. Vignette follows. `SoundEngine.setBulletTime` sweeps the master low-pass filter and plays synthesized bass enter/exit sweeps. Focus drains at `TIME.drainPerSec` and refills at `TIME.refillPerSec` only while unpaused and outside hit-stop; at `0` it switches off; activation is refused when `focus < TIME.minFocus`.
- **R-11 HUD & frame loop:** reactive `#crosshair` (`data-state`: `idle`, `hit` combo pulse, `parry` gold/green flash, `guard` rotated diamond, `palm` bullet-stop ring), Focus bar, live Health bar (`setHealth`), non-repeat `H` toggles the controls panel (including Phase 2 combat, `E` bullet-stop, and `T` dummy burst bindings). `main.ts` caps frame delta once at `LOOP.maxFrameSec` for hit-stop, focus, fixed-step simulation, and FX; `renderer.info.reset()` runs once before the two render passes so dev stats report whole-frame draw calls; dev FPS statistics use uncapped frame times over a rolling 60 s window of unpaused frames, refreshed once per second and restarted on resume.
- **R-12 Martial Arts & Parry:** available in all movement modes (`ground`, `air`, `wallrun`, `flying`). Left Click (`LMB`) chains a 4-hit Wing Chun combo (`COMBAT.comboSteps = 4`: alternating vertical-fist punches, whipped palm-hook, and double-palm finisher with `COMBAT.finisherDamage`, `COMBAT.finisherKnockback`, and `COMBAT.finisherRecoverySec`), buffering strikes pressed mid-attack (`COMBAT.bufferWindowSec`) and chaining within `COMBAT.comboWindowSec` before resetting to step 1. `F` or Middle Click (`MMB`) executes a push/roundhouse kick (`COMBAT.kickRange`, `COMBAT.kickDamage`, `COMBAT.kickKnockback`). Right Click (`RMB`, `contextmenu` suppressed while locked) holds Guard and opens a `180 ms` (`COMBAT.parryWindowSec = 0.18`) Perfect Parry window when `guardCooldownTimer === 0`. Frontal incoming bullets or melee hits within the `180 ms` window resolve as `'parried'` (`0` damage, `60 ms` real-time hit-stop via `COMBAT.hitStopSec = 0.06`, radial gold/green sparks, directional camera punch, metallic parry clang, and a `COMBAT.counterWindowSec` counter window multiplying the next attack's damage by `COMBAT.counterDamageMultiplier = 1.5`). Frontal hits after `180 ms` while holding Guard resolve as `'blocked'` (`COMBAT.guardedDamageFactor = 0.2`, dealing `0.02` chip damage per bullet). Unblocked bullets deal `COMBAT.bulletDamage = 0.1` chip damage, and Health regenerates to `1.0` at `COMBAT.regenPerSec` after `COMBAT.regenDelaySec = 3` s without damage (no death screen until Phase 3). A temporary street training dummy at `(0, 0, -8)` (`COMBAT.dummyZ`) recoils along a damped spring on melee hits and fires a 3-round burst toward the player on non-repeat `T`.
- **R-13 Bullet Stopping & Projectiles:** fixed pool of `PROJECTILE.maxCount = 48` slots (`'flying' | 'frozen' | 'falling' | 'dead'`), recycling the oldest slot on overflow. Holding `E` (`KeyE`) while Bullet Time is active (`canStopBullets(stopBullets, timeScale.active)`) raises the player's palm using existing Focus drain (no extra drain) and freezes `'flying'` bullets inside the forward cone (`PROJECTILE.freezeRange`, `PROJECTILE.freezeCosHalfAngle`), holding them at `anchorPos` with micro-jitter (`PROJECTILE.freezeJitter`). Releasing `E` or exiting Bullet Time (including Focus reaching `0`) transitions all `'frozen'` bullets to `'falling'`, dropping harmlessly under `PLAYER.gravity` until hitting the street or a building. Flying bullets emit pooled concentric shockwave ripple rings scaled by Bullet Time slow intensity and resolve swept segment collisions against player capsule and world AABBs/ground.
- **R-14 First-Person Rig:** articulated 3D trenchcoat sleeves, leather-gloved hands, and kicking leg rendered in a dedicated overlay `Scene` + `PerspectiveCamera` (`near = 0.03`, `far = 5`) after the main city pass via `renderer.autoClear = false`, `renderer.clear()`, main pass, `renderer.clearDepth()`, and overlay pass. Merged limb geometries keep normal rendering to 4 overlay draw calls (+2 during kicks) with dedicated rig lighting and damped procedural pose blending across movement, supersonic flight, 4-hit Wing Chun strikes, kicks, crossed-forearm guard/parry snap, and open-palm bullet stopping.
- **R-15 Procedural Web Audio:** `SoundEngine` (`src/audio.ts`) synthesizes 100 % procedural audio via Web Audio API with zero external assets: pitch-scaled punch and kick whooshes, layered sub-thud + noise-crunch impacts, 3-partial metallic parry clang, supersonic pistol crack, Doppler flyby whiz, casing drop pings, flight launch/sonic boom/impact blasts, speed-scaled flight wind rush, detuned sub-harmonic bullet-freeze hum, and a master low-pass filter sweep (`20000 Hz ↔ 680 Hz`) with bass enter/exit sweeps on Bullet Time transitions.
- **NF-01:** Chrome stable, 1920×1080, Intel Iris Xe class GPU, default config, 60 s of supersonic flight and active combat + 3-round bullet burst with shockwave rings + overlay rig pass → rolling 60 s median ≥ 55 FPS, ≤ 3 building `InstancedMesh`es, and bounded projectile pool (`PROJECTILE.maxCount = 48`). If FPS fails, reduce `RAIN.count`, then `CITY.blocks*`. **Measured result:** automated check confirms ≤ 3 building `InstancedMesh`es (`city.test.ts`) and 48-slot projectile cap (`projectiles.test.ts`); Phase 1 manual browser playtest (2026-12-16) sustained 60 FPS (≥ 55 FPS met).

## Input rules

`event.repeat` is ignored for discrete actions (double-tap Space, `Q`/`CapsLock`, `H`, `F`, `T`). Space during `wallrun` wall-jumps, clears double-tap history, and never launches flight. Double-tap Space exiting flight consumes `jump` on that step. Flight descent uses `C` (`KeyC`) so `W + C` never triggers Chrome's `Ctrl+W`. Combat input is consumed separately via `consumeCombatInput()` (leaving `consumeIntent()` unchanged): `LMB` (`button === 0`) queues `punch`, `MMB` (`button === 1`, `preventDefault()`) or non-repeat `KeyF` queues `kick`, `RMB` (`button === 2`) holds `guard` (`contextmenu` suppressed while Pointer Lock is active), `KeyE` holds `stopBullets`, and non-repeat `KeyT` queues `fireDummy`. `resetHeld()` clears all held keys, held mouse buttons, and queued combat actions.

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

## Invariants

- The 120 Hz fixed step with `LOOP.maxFrameSec = 0.25` bounds simulation work to at most 30 steps per frame and caps focus drain and FX aging on long tab-switch gaps.
- Lateral tunnelling: ≤ 2.5 m per step at ≤ 300 m/s against footprints ≥ 16 m.
- Vertical tunnelling: prevented by swept `groundHeightAt` running before horizontal `resolveCollisions`.
- Wall contact removal applies only in `flying`, so angled airborne approaches to wall-runs are unaffected.
- Hit-stop freeze gating: `combat.hitStopTimer` (`60 ms`) ticks in real time *before* the simulation gate (and halts any remaining sub-steps on the parry frame), freezing player, projectile, dummy, atmosphere, and rig motion while preserving buffered combat input (`punch`/`kick`/`fireDummy`), audio playback, and real-time camera shake/punch decay.
- Pooled projectiles & swept hits: `ProjectileSystem` never exceeds `PROJECTILE.maxCount` (`48`) slots and tests swept line segments against both building AABBs/ground and the player cylinder so bullets cannot tunnel across thin steps.
- Overlay depth clear & call accounting: `renderer.autoClear = false` and `renderer.info.autoReset = false` pair with `renderer.info.reset()`, `renderer.clear()`, main scene pass, `renderer.clearDepth()`, and `FirstPersonRig` overlay pass so first-person limbs never clip into walls without degrading the main camera's `0.1..1200 m` depth buffer or undercounting dev draw calls.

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

## Known limits

Whole-frame draw-call count is displayed in dev stats rather than asserted in unit tests; only building `InstancedMesh` count (≤ 3) and projectile pool size (`48`) are asserted automatically. Automated browser smoke tests (`e2e/smoke.spec.ts`) verify WebGL2 boot, zero external requests, no-WebGL2 fallback, and Pointer Lock refusal UI, while visual fidelity, real Pointer Lock gameplay, audio playback, and the 60 s NF-01 FPS median require manual browser verification on target hardware.
