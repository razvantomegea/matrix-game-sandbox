# Phase 2.1: Third-Person Camera, Realistic Humans & Civilians, Day/Night IBL, and Photorealistic Post-Processing

Level: L3 (architectural) · Status: **BLOCKED** (waiting on Phase 2 implementation) · Revision: 0 · Date: 2026-12-16
Baseline: `a086a19` (Phase 1 only; Phase 2 plan at [2026-12-16-phase-2-combat-bullet-time-audio.md](./2026-12-16-phase-2-combat-bullet-time-audio.md) is `READY` but not yet implemented)
Durable doc target: [docs/specs/matrix-sandbox.md](../specs/matrix-sandbox.md) · Existing ADR: [ADR 0001](../adr/0001-architecture.md) · Planned ADR: `docs/adr/0002-realism-rendering-and-characters.md` (`new`, to be written when unblocked)

> **Unblock criteria:**
> 1. Implement and verify Phase 2 ([2026-12-16-phase-2-combat-bullet-time-audio.md](./2026-12-16-phase-2-combat-bullet-time-audio.md)) so `src/combat.ts`, `src/projectiles.ts`, `src/rig.ts`, and `src/audio.ts` exist at the new baseline commit.
> 2. Resolve all items in **§3 OPEN QUESTIONS** (`Q3`, `Q4`, and Phase 2 seam details).
> 3. Ground §2, §4, §5, §6, and §7 against the post-Phase-2 commit and verified Three.js `0.186.1` addon type signatures (`node_modules/three/examples/jsm/`).
> 4. Draft `docs/adr/0002-realism-rendering-and-characters.md` and run independent `review-change` in plan mode before changing status to `READY`.

---

# Part A — Why

## 1. Outcome, scope, and risks

### Problem & Goal
After Phase 2 delivers first-person martial arts, bullet stopping, and procedural audio, the sandbox is still locked to first-person view in a permanently dark, rainy, flat-shaded night city with no visible player body or street life. Phase 2.1 upgrades the visual and spatial experience with a smooth **First-Person / Third-Person camera toggle (`V`)**, a shared **realistic PBR human rig + drop-in Mixamo `.glb` loader** powering Neo and 15–25 reactive NYC civilians, live **Day/Night (`N`) and Rain/Wetness (`R`)** transitions backed by physical `Sky` + real-time `PMREMGenerator` IBL reflections, and a **post-processing pipeline** (`GTAOPass`, `UnrealBloomPass`, and `G` Matrix Green / Natural color grading) that holds the NF-01 frame budget.

### Requirements (continuing after Phase 2's R-12–R-15)
- **R-16 First-Person / Third-Person Camera (`V` key):**
  - Non-repeat `KeyV` smoothly transitions between First-Person (FP) and Third-Person (TP) behind-the-back view (over-the-shoulder offset on foot/combat; centered wider framing during supersonic flight with FOV increase and subtle banking roll).
  - Camera collision prevents the TP camera from clipping inside buildings or below the street (`y = 0`) by pulling in smoothly along the shoulder-to-camera ray/sphere.
  - In FP mode, render Phase 2's `FirstPersonRig` while keeping Neo's full-body mesh shadow-casting on the street without rendering into the FP camera.
  - In TP mode, hide `FirstPersonRig` and render Neo's full animated body.
- **R-17 Realistic Human Character System & Drop-in `.glb` Loader:**
  - Shared `MeshPhysicalMaterial` library: subtle skin sheen + procedural micro-pore normal/roughness textures (no plastic specular shine), matte woven wool/leather normal maps for Neo's trenchcoat and suits, and `clearcoat: 1.0` reflective sunglasses reflecting the live `PMREM` sky.
  - Anatomically proportioned, articulated procedural humanoid rig (sculpted torso/shoulders, tapered limbs, neck/jaw/head, layered collar/lapels/tie, hands, shoes, hair/sunglasses) with **spring-damper multi-panel trenchcoat tails** for Neo reacting to speed, jumps, kicks, and supersonic wind.
  - Full-body procedural animation driven by movement + Phase 2 combat state: idle breathing, stride cycle with counter-arm swing, wall-run tilt, guard stance, Wing Chun punches, high kicks, horizontal supersonic flight posture, and Bullet Time backward dodge lean.
  - Drop-in local `.glb` loader (`GLTFLoader` + `AnimationMixer`) supporting optional `public/models/{neo,agent,civilian}.glb` mapped to standard Mixamo bone names (`mixamorigHips`, `mixamorigSpine`, etc.), auto-discovered at dev/build time with **zero 404 console errors** when absent, automatically upgrading loaded materials with active `PMREM` reflections and shadow settings.
- **R-18 Reactive NYC Civilians & Phase 3 Agent Seam:**
  - Populate sidewalks with 15–25 varied NYC civilians (suit/coat/casual palettes, heights, walk speeds) walking along sidewalk paths without clipping into buildings.
  - React to `GameEvent` (`launch`, `impact`, `boom`) and Phase 2 gunfire/combat: looking up on launch, panicking/fleeing away from dive-bomb impacts, gunfire, or fights.
  - Expose a clean takeover hook (e.g. `claimNearestCivilian(pos)`) so Phase 3 Agents can morph into the nearest civilian without rewriting civilian management.
- **R-19 Day / Night (`N`) & Rain / Wetness (`R`) + Live IBL:**
  - Non-repeat `KeyN` smoothly transitions between **Nocturnal NYC** (default: overcast night sky, moon rim light, glowing office windows, active streetlamps casting light pools, wet asphalt reflections) and **Daytime NYC** (Three.js physical `Sky` shader with sun elevation + Rayleigh/Mie scattering, high-res directional sunlight tracking player, crisp sky reflections on glass towers, subtle midday haze, streetlamps OFF, window emissives turned down).
  - Regenerate a `PMREMGenerator` environment map from the active `Sky` whenever switching Day/Night so glass skyscrapers, puddles, and sunglasses reflect the live time of day.
  - Non-repeat `KeyR` toggles falling rain particles and dynamically adjusts street/rooftop asphalt roughness (glossy puddles when wet, matte/damp when dry).
- **R-20 Paired PBR City Maps & Photorealistic Post-Processing (`G` key):**
  - Upgrade city textures to paired **Albedo + Normal + Roughness** maps for concrete, brick, glass facades, and cracked asphalt while keeping ≤ 3 building `InstancedMesh`es.
  - Build an `EffectComposer` pipeline (MSAA `WebGLRenderTarget` where supported):
    - `GTAOPass` tuned for contact shadows around feet, building bases, and rooftop HVACs, with an automatic performance toggle disabling GTAO if rolling FPS drops below 55.
    - Subtle `UnrealBloomPass` with high luminance threshold so only bright sources (sun glints, muzzle flashes, lit windows, streetlamps) bloom without washing out daytime.
    - Final grading pass with `ACESFilmicToneMapping`, subtle vignette, and non-repeat `KeyG` toggle between **Cinematic Matrix Green LUT** (default, tuned for both day and night) and **Natural Photorealistic Color**.
  - Update `HUD` (`H` controls panel) with `V` (Camera FP/TP), `N` (Day/Night), `R` (Rain/Dry), and `G` (Matrix/Natural Color).

### Preserve
- Phase 1 movement/flight/wall-run/Bullet Time (`src/player.ts`, `src/timescale.ts`) and `KeyC` = Flight Descend.
- Phase 2 combat, `FirstPersonRig`, projectiles, and procedural Web Audio (once implemented).
- Startup defaults: **FP + Night + Rain + Matrix Green** (D-04).
- `e2e/smoke.spec.ts` guarantees: WebGL2 boot, zero `pageerror`, zero `console.error`, zero external network requests, no-WebGL2 fallback, and Pointer Lock refusal UI.
- Repo check command: `pnpm check` (`tsc --noEmit && biome check . && vitest run src --passWithNoTests`) and `pnpm prerelease`.

### Non-goals
- No third-party CDN asset fetches or bundled copyrighted `.glb` models in git.
- No Phase 3 Agent AI, morph VFX, or enemy combat behavior (only the civilian takeover hook).
- No WebGPU/TSL port (WebGL2 only, per ADR 0001).

### Constraints
- **NF-01 (Frame budget):** Chrome stable, 1920×1080, Intel Iris Xe class GPU, 15–25 civilians + Neo + post-processing in both Day and Night modes → rolling 60 s median ≥ 55 FPS (60 FPS target) and ≤ 3 building `InstancedMesh`es. Automatic fallback: if rolling FPS drops below 55, disable `GTAOPass` first (keeping bloom + grading), then reduce rain count if needed.
- **Zero console errors & zero external requests:** Verified by `e2e/smoke.spec.ts`; optional `.glb` discovery uses a Vite virtual module (D-03) so absent models never issue 404 requests.
- **Modularity & strictness:** Modules ~150–350 lines, `strict: true`, `noUncheckedIndexedAccess: true`, Biome clean.

### Risks
- **Post-processing + MSAA + GTAO GPU cost** on integrated GPUs (mitigated by half-res / tuned `GTAOPass` + auto-disable below 55 FPS).
- **Overlay `FirstPersonRig` + `EffectComposer` interaction:** Phase 2 renders `FirstPersonRig` in a secondary overlay pass with `clearDepth()`; Phase 2.1 must verify exact pass ordering so `GTAOPass` and `UnrealBloomPass` do not corrupt depth or bloom on the FP rig.
- **Live `PMREMGenerator` hitch on `N` press:** Generating a PMREM cubemap from `Sky` must happen cleanly on toggle (or cached for Day / Night presets) to avoid multi-frame stalls during transitions.

---

## 2. Before → after

*BLOCKED — exact `path#symbol` traces for `FirstPersonRig`, combat poses, and gunfire will be grounded once Phase 2 is committed.*

Preliminary behavioral homes (subject to Q4):
- Camera rig & FP/TP transition + collision: `src/camera.ts` (`new`) + `src/collision.ts` (if Q3 = A).
- Character subsystem: `src/characters/` (`materials.ts`, `human-rig.ts`, `asset-loader.ts`, `civilians.ts`).
- Day/Night, `Sky`, `PMREMGenerator`, Rain/Wetness: `src/atmosphere.ts` + `src/city.ts`.
- Post-processing (`EffectComposer`, `GTAOPass`, `UnrealBloomPass`, Matrix/Natural grading): `src/postprocessing.ts` (`new`).

---

## 3. Decisions

- **D-01 (Q1) — Sequence Phase 2.1 after Phase 2 implementation**
  - Alternatives: Plan on Phase 1 with placeholder seams vs. implement Phase 2 first.
  - Choice: Implement Phase 2 first, then finalize Phase 2.1 grounded against the real Phase 2 codebase.
  - Rationale & tradeoff: Avoids speculative seams around `FirstPersonRig`, combat poses, and gunfire; defers Phase 2.1 execution until Phase 2 passes review.
  - Provenance: User-confirmed (2026-12-16).
- **D-02 (Q2) — Bind FP/TP Camera Toggle to `V`, preserve `C` for Flight Descend**
  - Alternatives: `V` for camera toggle (keep `C` descend) vs. `C` for camera toggle (move descend to `X`).
  - Choice: `KeyV` toggles FP/TP; `KeyC` remains Flight Descend.
  - Rationale & tradeoff: Preserves Phase 1 flight muscle memory and avoids Chrome's `Ctrl+W` hazard; differs from the `C` key mentioned in the initial prompt.
  - Provenance: User-confirmed (2026-12-16).
- **D-03 (Q5) — Zero-404 `.glb` auto-discovery via Vite virtual module**
  - Alternatives: Vite virtual module scanning `public/models/*.glb` vs. static `public/models/manifest.json`.
  - Choice: Vite virtual module in `vite.config.ts` exporting the list of present `public/models/*.glb` files at dev/build time.
  - Rationale & tradeoff: Truly zero-config drop-in (`neo.glb`, `agent.glb`, `civilian.glb`) and zero 404 console errors for `e2e/smoke.spec.ts`; adds ~20 lines to `vite.config.ts`.
  - Provenance: User-confirmed (2026-12-16).
- **D-04 (Q6) — Preserve Phase 1 startup defaults**
  - Alternatives: Start in FP + Night + Rain + Matrix Green vs. TP + Day + Dry + Natural.
  - Choice: Start in **FP + Night + Rain + Matrix Green**; `V` / `N` / `R` / `G` toggle live.
  - Rationale & tradeoff: Preserves the opening Matrix atmosphere and Phase 1 expectations; new realism modes are one keypress away.
  - Provenance: User-confirmed (2026-12-16).

### OPEN QUESTIONS
1. **Q3 — Camera collision engine (skipped in Round 1):** Extend `src/collision.ts` with a pure swept-sphere/raycast (`raycastWorld`) against building AABBs + ground plane (recommended, zero new deps, Vitest-testable) OR add `@dimforge/rapier3d-compat` WASM now? *Impact:* §4 collision contract, dependencies, ADR 0002. *Resolution:* Ask user when unblocking after Phase 2.
2. **Q4 — Module layout (clarified: zero realism difference, awaiting choice):** Keep ADR 0001's flat `src/` layout (extend `src/atmosphere.ts`, `src/city.ts`, `src/collision.ts`, `src/hud.ts`; add `src/camera.ts`, `src/postprocessing.ts`; group characters under `src/characters/`) OR reorganize into `src/player/`, `src/world/`, `src/characters/`, `src/shaders/`? *Impact:* All file paths in §4–§6. *Resolution:* Ask user when unblocking after Phase 2.
3. **Phase 2 integration details (blocked on Phase 2 commit):** Exact `CombatState` pose fields for Neo's full-body Wing Chun / kick / guard / Bullet Time dodge animations, gunfire event shape for civilian panic, and `FirstPersonRig` overlay pass integration with `EffectComposer`. *Resolution:* Inspect post-Phase-2 `src/combat.ts`, `src/projectiles.ts`, `src/rig.ts`, and `src/main.ts`.
4. **Three.js `0.186.1` addon signatures (verified paths exist, signatures not yet read):** Read exact constructor/property types for `Sky`, `GLTFLoader`, `EffectComposer`, `RenderPass`, `GTAOPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`, and `PMREMGenerator` in `node_modules/@types/three` / `node_modules/three/examples/jsm/`. *Resolution:* Read when unblocking §4–§6.

---

## 4. Contracts

*BLOCKED — to be authored once Phase 2 lands and Q3/Q4 are resolved.*

---

# Part B — Do

## 5. Baseline and preflight
*BLOCKED — baseline will be updated to the post-Phase-2 commit, with verbatim anchors verified against that commit.*

Verified Three.js `0.186.1` addon paths at `a086a19`:
- `three/examples/jsm/objects/Sky.js`
- `three/examples/jsm/loaders/GLTFLoader.js`
- `three/examples/jsm/postprocessing/EffectComposer.js`
- `three/examples/jsm/postprocessing/RenderPass.js`
- `three/examples/jsm/postprocessing/GTAOPass.js`
- `three/examples/jsm/postprocessing/UnrealBloomPass.js`
- `three/examples/jsm/postprocessing/ShaderPass.js`
- `three/examples/jsm/postprocessing/OutputPass.js`

## 6. Steps
*BLOCKED — to be authored with verbatim anchors and per-step checks once Phase 2 is committed.*

## 7. Verification matrix
*BLOCKED — to be authored alongside §6; will cover Vitest unit tests (camera collision/framing, coat physics, civilian steering/panic/takeover, day/night/rain/LUT state), `pnpm check`, `pnpm build`, `pnpm test:e2e`, and manual 60 s Day/Night FPS verification.*

## 8. Stop conditions
Standard `PLAN-TEMPLATE.md` stop conditions apply once status reaches `READY`.

## 9. Durable doc target
- [docs/specs/matrix-sandbox.md](../specs/matrix-sandbox.md) — Keep: R-16–R-20 behavior, camera/character/civilian/environment/post-processing contracts and invariants, behavioral homes, updated controls (`V`, `N`, `R`, `G`), and decisions D-01–D-04 (+ resolved Q3/Q4).
- `docs/adr/0002-realism-rendering-and-characters.md` (`new`) — Architectural decisions for `EffectComposer` + `GTAOPass` auto-throttle, live `PMREMGenerator` IBL, and optional local `.glb` auto-discovery.
- Final step in §6 distills lasting truths into these docs before review; delete this plan file once review passes.
