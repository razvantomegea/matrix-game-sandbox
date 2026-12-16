# Phase 2: First-Person Martial Arts, Bullet Time Stopping, and Procedural Web Audio

Baseline: `a086a19` · Level: L2 · Status: READY 2026-12-16

## Outcome
In Pointer Lock, the player sees an articulated first-person trenchcoat/gloved-hand rig (plus kicking leg during kicks) rendered cleanly over the city without wall clipping. The player can chain a 4-hit Wing Chun combo (Left Click), push/roundhouse kick (`F` or Middle Click), guard and trigger a 180 ms Perfect Parry (Right Click, with 60 ms hit-stop, radial sparks, camera punch, and counter window), stop incoming bullets in mid-air with a palm-raise (`E` while in `Q`/`CapsLock` Bullet Time) and drop them on release, hear 100% procedural Web Audio for all combat/bullet/flight/time-scale actions, see reactive crosshair and live Health/Focus HUD feedback, and verify every mechanic against a street training dummy at `(0, 0, -8)` that fires 3-round bursts on `T`.

## Preserve
- Phase 1 movement state machine and `Intent` contract in `src/player.ts#updatePlayer` (`ground`/`air`/`wallrun`/`flying`, wall-jump priority, flight launch/exit, supersonic bank/boom, dive-bomb).
- `src/timescale.ts#createTimeScale`, `toggle`, `tick` (`TIME.worldSlow = 0.15`, `TIME.playerSlow = 0.45`, focus drain/refill).
- `src/player.ts#GameEvent` seam (`launch`, `boom`, `impact`, `land`) and `src/fx.ts#createFxSystem` FIFO crater decals and travelling boom cone.
- Startup fail-fast checks (`src/hud.ts#requireElement`, no-WebGL2 fallback, Pointer Lock refusal message) and `e2e/smoke.spec.ts` zero-external-request guarantee.
- Repo check command: `pnpm check` (`tsc --noEmit && biome check . && vitest run src --passWithNoTests`).

## Constraints
- **NF-01 (frame budget):** Chrome stable, 1920×1080, active combat + 3-round bullet burst with shockwave rings + overlay rig pass → rolling 60 s median ≥ 55 FPS, ≤ 3 building `InstancedMesh`es, and bounded projectile pool (`PROJECTILE.maxCount = 48`) with shared geometries; traded off: overlay rig adds ~3–4 draw calls and uses its own rig lighting instead of city shadows.
- **Zero external assets:** All sound effects are procedurally synthesized via Web Audio API after the **JACK IN** user gesture; zero network fetches (`e2e/smoke.spec.ts`).
- **Modularity & strictness:** New modules stay within ~150–350 lines, strict TypeScript (`tsconfig.json`), and Biome rules (no `any`, no `enum`, no `@ts-ignore`).

## Decisions
- **D-01 Flat `src/` layout & extend existing owners** — Follow ADR 0001's flat `src/` layout, reuse `src/timescale.ts`, and extend `src/hud.ts` rather than creating `src/combat/` / `src/audio/` subdirectories or duplicating Bullet Time; cost: file paths differ from the prompt's sketch (`src/combat.ts`, `src/projectiles.ts`, `src/projectile-fx.ts`, `src/rig.ts`, `src/audio.ts`). (answered by human, 2026-12-16)
- **D-02 Overlay render pass with `clearDepth()` for first-person rig** — Render the articulated rig in a dedicated overlay `Scene` + `PerspectiveCamera` after the main scene with `renderer.autoClear = false` and `renderer.clearDepth()`; prevents wall-run and kick clipping without degrading 1200 m depth precision; cost: ~3–4 extra draw calls and dedicated rig lights. (answered by human, 2026-12-16)
- **D-03 Combat & `E` Stop Bullets in all movement modes** — Allow punch, kick, guard/parry, and `E` Stop Bullets in `ground`, `air`, `wallrun`, and `flying`; `E` requires active Bullet Time and uses the existing Focus drain (no extra drain), dropping frozen bullets under gravity when `E` is released or Focus hits `0`; cost: aerial/flight kicks reuse the same kick state. (answered by human, 2026-12-16)
- **D-04 Street dummy at `(0, 0, -8)` + `T` burst + shared Parry + regenerating chip Health** — Place one standing dummy at `(0, 0, -8)` that reacts to melee knockback/recoil and fires a 3-round burst toward the player on `T`; both incoming bullets and Phase 3 melee hits share the 180 ms Perfect Parry window; unblocked bullets deal `0.1` chip damage (`0.02` guarded, `0` parried) and Health regenerates to `1.0` after 3 s without damage (no death screen until Phase 3); cost: temporary dummy logic lives alongside combat until Phase 3 Agents replace it. (answered by human, 2026-12-16)

## Behavioral home
`src/combat.ts` (`new`) — owns the pure martial arts state machine (4-hit Wing Chun combo with input buffer & combo windows, kick, guard stance, 180 ms Perfect Parry window, counter-window flag, 60 ms hit-stop timer, player health/regen), the Phase 3 `HitEvent` / `sweepMeleeHit` / `evaluateIncomingHit` seam, and the temporary street `DummyState`. Does not own Three.js meshes, Web Audio, or bullet physics.

Other files touched:
- `src/config.ts` — add `COMBAT` and `PROJECTILE` gameplay tuning constants.
- `src/input.ts` — extend with mouse buttons (LMB/MMB/RMB, `contextmenu` suppression), `KeyF`, `KeyE` (hold), and non-repeat `KeyT` via `consumeCombatInput()` (leaves `consumeIntent()` unchanged).
- `src/projectiles.ts` (`new`) — pure pooled projectile simulation (`flying`/`frozen`/`falling`/`dead`), `E` forward-cone bullet freeze/jitter/gravity drop, and world/player hit resolution (no Three.js `Scene`/mesh objects, matching ADR 0001).
- `src/projectile-fx.ts` (`new`) — pooled Three.js bullet and slow-motion concentric shockwave ripple ring visuals synced from `ProjectileSystem` state, plus the temporary street dummy mesh helper (deleted when Phase 3 Agents replace it).
- `src/rig.ts` (`new`) — articulated 3D first-person limb rig (black trenchcoat sleeves, leather-gloved hands/forearms, kicking leg) in an overlay `Scene` + `PerspectiveCamera` with damped procedural pose blending.
- `src/audio.ts` (`new`) — 100% procedural `SoundEngine` (whooshes, layered thud + crunch impacts, metallic parry clang, pistol crack, Doppler whiz, freeze hum, flight sonic boom + speed-scaled wind rush, Bullet Time low-pass + bass enter/exit sweep).
- `src/fx.ts` — remove `playBassDrop` (moved to `src/audio.ts`); add radial parry/impact spark bursts and directional camera punch (keeps `createFxSystem` init free of extra `scene.children` so existing `src/fx.test.ts` assertions stay intact).
- `src/hud.ts`, `index.html`, `src/style.css` — wire `setHealth(value)`, reactive crosshair states (combo hit pulse, green/gold Perfect Parry flash, guard/palm indicator), and update the `H` controls panel with Phase 2 + `T` bindings.
- `src/main.ts` — wire `SoundEngine` on **JACK IN**, `CombatState`, `ProjectileSystem`, `ProjectileFx` (including temporary street dummy visuals), `FirstPersonRig` overlay render pass (`renderer.clear()` + main pass + `clearDepth()` + overlay pass, resizing both cameras), 60 ms hit-stop gating (hit-stop timer ticks in real time *before* the simulation gate, freezing player/projectile/world/rig motion while audio, camera punch/shake, and combat input buffering continue), flight wind audio, and HUD updates.

## Test seams
- `src/combat.test.ts` (`new`, Vitest headless) — catches combo chaining, input buffering, kick knockback, 180 ms Perfect Parry vs normal block vs unblocked damage, 60 ms real-time hit-stop expiry + buffered counter-attack preservation, health regen, `sweepMeleeHit` geometry, and dummy knockback; misses visual rig pose and feel.
- `src/projectiles.test.ts` (`new`, Vitest headless, pure state with zero Three.js `Scene`/meshes) — catches pool reuse/cap, `E` cone bullet freezing while Bullet Time is active, gravity drop on `E` release or Bullet Time exit, building/ground collision, and parry/hit dispatch; misses ripple shader/visual appearance.
- `src/input.test.ts` (`existing`, extended) — catches LMB/MMB/RMB, `F`, `E` hold, non-repeat `T`, and `resetHeld()` cleanup; misses real Pointer Lock browser quirks.
- `src/fx.test.ts` (`existing`, extended) — catches radial spark burst spawning/expiry and camera punch decay; misses visual fidelity.
- `pnpm check` + `pnpm test:e2e` (`existing`) — catches strict TypeScript, Biome lint/format, all unit tests, WebGL2 boot, and zero external requests; misses subjective combat/audio feel (verified manually in `pnpm dev`).

## Steps
1. Add `COMBAT` and `PROJECTILE` tuning to `src/config.ts` and extend `src/input.ts` + `src/input.test.ts` with mouse buttons, `F`, `E`, and `T` — check: `pnpm vitest run src/input.test.ts`.
2. Build `src/combat.ts` and `src/combat.test.ts` (4-hit Wing Chun combo + input buffer, kick, guard/180 ms Perfect Parry, 60 ms hit-stop, health + regen, `HitEvent`/`sweepMeleeHit` seam, `DummyState`) — check: `pnpm vitest run src/combat.test.ts`.
3. Build `src/projectiles.ts` (pure simulation), `src/projectiles.test.ts`, and `src/projectile-fx.ts` (pooled bullets + slow-mo concentric shockwave ripple rings) — check: `pnpm vitest run src/projectiles.test.ts`.
4. Build `src/rig.ts` (articulated overlay `Scene` + `PerspectiveCamera` with trenchcoat sleeves, leather-gloved hands/forearms, kicking leg, damped procedural poses) — check: `pnpm tsc --noEmit`.
5. Build `src/audio.ts` (`SoundEngine`: whooshes, impact thud/crunch, parry clang, pistol crack, Doppler whiz, freeze hum, sonic boom, flight wind rush, Bullet Time enter/exit low-pass + bass sweep) and add parry/impact sparks and camera punch to `src/fx.ts` + `src/fx.test.ts` coverage — check: `pnpm vitest run src/fx.test.ts && pnpm tsc --noEmit`.
6. Update `src/hud.ts`, `index.html`, and `src/style.css` (live `setHealth`, reactive crosshair pulse/parry flash, updated `H` controls list), remove `playBassDrop` from `src/fx.ts` as `src/main.ts` switches to `SoundEngine`, and wire everything in `src/main.ts` (`ProjectileFx` + temporary dummy visuals, overlay pass with `renderer.clear()` + `clearDepth()`, real-time 60 ms hit-stop gate preserving buffered combat input, audio lifecycle on **JACK IN** / pause) — check: `pnpm check`.
7. Run full verification (`pnpm check`, `pnpm build`, `pnpm test:e2e`) and distill Phase 2 behavior, contracts, invariants, and decisions into `docs/specs/matrix-sandbox.md` — check: `pnpm check && pnpm build && pnpm test:e2e` pass and `docs/specs/matrix-sandbox.md` contains the Keep list.

## Open questions
- (none)

## Durable doc target
`docs/specs/matrix-sandbox.md`
Keep: Phase 2 behavior (R-12 Martial Arts & Parry, R-13 Bullet Stopping & Projectiles, R-14 First-Person Rig, R-15 Procedural Web Audio, updated R-11 HUD/controls), `HitEvent` / `IncomingHit` / `ParryResult` Phase 3 combat seam, `COMBAT` & `PROJECTILE` tuning table, invariants (hit-stop freeze gating, pooled projectiles, overlay depth clear), behavioral home (`src/combat.ts`), and decisions D-01–D-04.
Final step: distill these into `docs/specs/matrix-sandbox.md` before review; delete this plan once review passes.
