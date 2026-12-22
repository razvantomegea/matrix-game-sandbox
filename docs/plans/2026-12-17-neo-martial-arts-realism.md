# Neo kinetic-chain martial arts, anatomy, Verlet coat, and mocap clips

L3 · **ACCEPTED** (engineer acceptance 2026-12-17; rev 2) · rev 2
Baseline: `main` @ `3662904` · 2026-12-17
Durable doc target: `docs/specs/matrix-sandbox.md` (R-14, R-17, new R-34..R-38) + new `docs/adr/0004-neo-martial-arts-and-cloth.md` (§9).

# Part A — Why

## 1. Outcome, scope, and risks

Neo's procedural body reads as a mannequin: rigid primitive geometry, three rigid coat boxes, flat-black fabric, and strikes that are a single `strikeEnvelope` lerp on the arms only (`src/characters/human-rig.ts#solvePose`). Feet slide because stride phase is `clock += dt * (2.2 + hs * 0.9)`, unrelated to ground travel. A dropped-in `neo.glb` plays only `animations[0]`. Goal: kinetic-chain martial arts, no-slip locomotion, anatomical body + Verlet coat, and a zero-code-edit Mixamo clip pipeline — shipped as four milestones **A → D**, each green and reviewed independently (D-01).

Requirements:

- **R-01 Strike phases (visual).** Every Neo strike renders four stages derived from existing `CombatState` timing (D-02): *anticipation* = `windup`; *snap* = `active` from `t = 0` to `COMBAT.strikePeakFraction` (new, `1 / 1.35`, the existing `strikeEnvelope` peak); *hold* = rest of `active` (+ global hit-stop on contact, R-02); *recovery* = `recovery` + spring settle (95 % settled 180 ms after recovery start). Example: punch 1 → anticipation 50 ms, snap ≈ 52 ms, hold ≈ 18 ms (+60 ms on hit), recovery 100 ms gameplay + visual settle to 180 ms.
- **R-02 Hit-stop on contact.** A connecting Neo punch/elbow/kick sets the existing global `hitStopTimer = COMBAT.hitStopSec` (60 ms) **at the snap peak**, not at hit registration (D-03). Damage/knockback still apply at registration (unchanged). During the freeze the striking distal joint vibrates by `0.03 · (h / hitStopSec) · sin(h · 2π · 45)` rad where `h = combat.hitStopTimer` (ticked in real time by `main.ts#tickHitStop`), applied post-damp to the Three.js joint on every `actor.update` call **including `rigDt === 0`**; never derived from `dt`.
- **R-03 Kinetic chain.** In snap, joint groups reach extension in order with normalized delays pelvis 0 → spine 0.15 → shoulder/hip-of-limb 0.30 → elbow/knee 0.45, each with exponential ease-out `1 − 2^(−10x)` (C-02).
- **R-04 Move silhouettes** (orthodox, left lead; C-05): combo 1 lead (left) vertical-fist jab; 2 rear (right) cross with rear-foot pivot; 3 stepping lead (left) horizontal elbow, torso yaw change coil→peak = −1.05 rad (60°); 4 spinning right back-fist, `bodyYaw` 0 → −2π with head spotting early; kicks alternate **push → roundhouse** within `COMBAT.comboWindowSec`, reset to push after (D-04); guard = Wing Chun forearm frame; parry (`parryFlashTimer > 0`) = lead-hand Pak Sao + torso slip; Bullet Time dodge = sharp back/side lean with trailing limbs.
- **R-05 Combat stance.** Grounded, `speed < PLAYER.walkSpeed * 0.6`, and within `NEO_STANCE_HOLD_SEC = 2.5` s of any swing/guard → bladed stance (C-05 "stance"), knees bent, front hand open-extended, rear hand guarding, 2 Hz / 12 mm hip bounce. Otherwise the existing relaxed idle.
- **R-06 No-slip stride** (all humanoids; C-03): stance-phase foot hip-relative sagittal offset (local −Z is forward) is linear in time so the planted foot's horizontal velocity relative to ground is ≤ 5 % of `horizontalSpeed` for speeds 1–16 m/s.
- **R-07 Flight posture blend:** run → launch tuck (flying, `flyAmount < 0.5`, `verticalVel > 3`) → existing angled/horizontal flight; banking roll unchanged.
- **R-08 Anatomy** (shared builder, all humanoids): lathe torso with ribcage→waist taper, deltoids, neck/jaw/brow/nose/ears, hair sculpt, contoured lathe trousers, heeled boots, hands with open and fist variants (4 fingers + thumb, D-08); Neo coat upper with mandarin collar, double-breasted seam + 6 buttons, fitted sleeves. Budget: ≤ 8 000 triangles and ≤ baseline + 4 meshes per procedural humanoid (baseline measured in §5).
- **R-09 Verlet coat skirt** (Neo procedural only; C-04): replaces the three rigid panels and `stepCoatPhysics`; trails with velocity, flares on spin/roundhouse, lifts on falls, flutters in supersonic flight; no particle inside leg/hip capsules after a step; vertical segments within ±10 % of rest length.
- **R-10 Neo materials** (Neo set only, D-09): coat/trouser `sheen 0.45`, `sheenRoughness 0.65`, `sheenColor 0x5b6770`; skin `roughness 0.62`, `clearcoat 0`; glasses `metalness 0.9`, `roughness 0.05`, `clearcoat 1`.
- **R-11 Micro-lunge** (D-05; C-06): on `windup → active` while `player.mode === 'ground'`, Neo moves forward over the snap by `min(max, surfaceDist − 0.4)` toward the nearest in-cone target **within the attack's sweep range** (`meleeRange` / `kickRange`), or `0.5 × max` on whiff, resolved with `resolveCollisions` every step. The lunge is cosmetic closure only: `tryRegisterMeleeHit` sweeps exactly once (it sets `hitRegistered` before sweeping), so hit outcome is decided before the lunge and never changes. The lunge cancels (`remaining = 0`) when `player.mode !== 'ground'` or `combat.phase !== 'active'`. Max: jab/cross 0.35 m, elbow 0.6 m, finisher 0.45 m, kicks 0.4 m.
- **R-12 Strike trails:** kicks and the finisher only, snap + hold stages, dark translucent ribbon (`0x0b0f0d`, opacity ≤ 0.22), fades within 120 ms, third-person only.
- **R-13 Mocap clips:** `public/models/neo/anims/<name>.glb` for names in C-07 are discovered at build/dev time, loaded only when `public/models/neo.glb` exists (D-06), root X/Z stripped, driven by Neo's state with `crossFadeTo` 0.08 s (combat) / 0.2 s (locomotion). Missing state clip → nearest available clip via fallback chain; nothing in the chain → existing procedural spine/chest/neck/head drive (D-07).
- **R-14 First-person sync:** `src/rig.ts` reads the same `strikeKinematics` (C-02) so FP and TP stages align on the same frame; FP keeps its own silhouettes (no camera spin); combo 4 becomes a right back-fist sweep; roundhouse sweeps the leg from the side.

**Preserve:** every `COMBAT` duration, hit sweep, damage, and knockback; `strikeEnvelope` and its tests; parry hit-stop; zero-404 / zero-request discovery for absent models (NF-02); corrupt `.glb` → `pack.errors` + `console.warn`; `'shadow-only'` FP isolation (R-14 spec, Neo dedicated materials only); `virtual:character-models` stays outside `tsconfig.json`; civilian and Agent materials; headless Vitest.

**Non-goals:** retuning gameplay timings; full 13-bone procedural→Mixamo retarget (D-07); IK foot planting on slopes/stairs; cloth on `.glb` Neo, Agents, or civilians; committing any `.glb`.

**NF scenarios:**
- *NF-01 (extended), normal:* existing 60 s scenario + Neo in TP repeatedly comboing and roundhouse-kicking, Day and Night → rolling median ≥ 55 FPS on Iris Xe class. Traded-off: per-humanoid triangle count (R-08 budget).
- *Cloth cost:* 112 particles × 4 iterations × ≤ 4 substeps/frame → `stepCoatCloth` ≤ 0.3 ms per frame in Chrome on the same machine (DevTools performance sample, M-4).
- *NF-02:* `pnpm build && pnpm test:e2e` with absent `public/models/` → 0 requests/404s/console errors (unchanged e2e).

**Risks / rollout:** local, reversible, no data. Main risks: (1) global hit-stop on every landed hit changes combat pacing (user-confirmed); (2) anatomy raises per-civilian vertex cost — bounded by R-08 and measured in M-4; (3) Mixamo clip pacing at superhuman speeds still skates (action `timeScale` clamped ≤ 2.5) — documented limit; (4) Agents share the martial-arts solver (D-10). Each milestone is a separate commit; rollback = revert that commit.

## 2. Before → after

**Example:** grounded Neo, combo step 2 (cross), Agent 1.9 m ahead.

- **Before (observed):** `src/simulation.ts#stepSimulation` → `src/combat.ts#updateCombat` (`windup` 50 ms → `active`: `tryRegisterMeleeHit` → `onHit` → `applyHitToAgent`) → `src/main.ts#frame` → `neoView.update` → `human-rig.ts#updateHumanoidActor` → `solvePose`: right arm `x = 0.8 + 0.75u`, spine/hips yaw `0.4u / 0.2u`, damped at `STRIKE_EASE = 30`. Legs, pelvis height, feet: unchanged. No hit-stop. Coat: `stepCoatPhysics` rotates 3 rigid boxes. Failure: arm-only, linear-feeling, no weight transfer.
- **After:** `updateCombat` enters `active`, registers the hit (`pendingHitStop = true`), `src/strike-lunge.ts#planStrikeLunge` plans `min(0.35, 1.9 − 0.42 − 0.4) = 0.35 m`; `stepSimulation` applies it over ≈ 52 ms with `resolveCollisions`. At `phaseTime ≥ 0.74 × 70 ms` combat sets `hitStopTimer = 0.06`; `main.ts` freezes sim/rig. Render: `src/characters/martial-arts.ts#applyMartialArtsPose` reads `strikeKinematics` (stage `snap`, `snapT`) → hips yaw −0.75 → +0.25 first, spine/chest next, right shoulder then elbow last; rear leg pivots `y +0.6`; lead hand returns to guard; during hit-stop the right forearm vibrates. Recovery springs back to the bladed stance. The Verlet skirt swings with the hip turn. FP rig uses the same `snapT` for the right-hand thrust.
- **Failure paths:** whiff → no hit-stop, lunge `0.175 m`, hold = 18 ms tail. Active phase overflowed in one large step → pending hit-stop fires on `active → recovery`. Lunge into a wall → `resolveCollisions` pushes out each step. Clip `.glb` corrupt → one `console.warn`, state uses fallback chain.
- **Behavioral home:** `src/characters/martial-arts.ts` (strike/stance/guard/parry/dodge pose). Readers also need `src/strike-motion.ts` (timing curve), `src/characters/pose.ts` (pose shape), `src/characters/human-rig.ts` (composition and damping).

## 3. Decisions

- **D-01 (user):** one L3 plan, milestones A (S-01..S-08), B (S-09..S-13), C (S-14..S-17), D (S-18..S-21), each green + reviewed.
- **D-02 (user):** keep `COMBAT` timings; four stages are visual. *Tradeoff:* gameplay recovery stays 100 ms; visual recovery extends via spring and is overridden by the next strike.
- **D-03 (user + repository constraint):** global hit-stop on landed hits reusing `hitStopTimer`. Delegated detail: fire at snap peak via `pendingHitStop`, because hits register at `windup → active` (`combat.ts#updateCombat`) when the limb is not yet extended, and `rigDt = 0` during hit-stop would freeze an unextended pose.
- **D-04 (user):** kick variant alternates push/roundhouse inside the combo window; same range/damage/sweep.
- **D-05 (user):** lunge as position displacement in a new `src/strike-lunge.ts` (not a velocity impulse: `player.ts` overwrites ground `vel.x/z` from wish velocity each step, line ≈ 326).
- **D-06 (user):** keep `public/models/neo.glb`; clips under `public/models/neo/anims/`. Virtual module lists top-level **files only** (a bare `neo` directory entry would match `ROLE_PATTERN` and request a missing `/models/neo.glb`) plus `neo/anims/<file>` entries.
- **D-07 (user):** missing clip → fallback chain; no unverified full-limb retarget.
- **D-08 (user):** hands are two merged variants (open/fist) toggled by `grip ≥ 0.5`, not jointed fingers.
- **D-09 (user):** material changes on Neo's set only.
- **D-10 (delegated, reversible):** Agents pass `agent.pose: CombatState` into the same rig (`src/agents/agent-render.ts:248`), so they inherit the new silhouettes; `kickVariant` stays `'push'` for them (initialized by `createCombatState`). Alternative (Neo-only solver flag) rejected as an extra branch with no user value.
- **D-11 (delegated):** strike clips are scrubbed (`action.time = progress × clip.duration`) rather than played, so mocap stays frame-locked to combat phases and hit-stop. *Tradeoff:* mocap peak frame may not align with snap peak.
- **D-12 (repository constraint):** files use repo kebab-case under existing owners (`human-rig.ts` is 564 lines; pose solving moves out to bring it ≤ 350).

### OPEN QUESTIONS

None. (Visual tuning of C-05 values within ±25 %, signs fixed, is part of manual review M-2.)

## 4. Contracts

**C-01 `src/config.ts` → `COMBAT` additions:** `strikePeakFraction: 1 / 1.35`, `lungeStopGapM: 0.4`, `lungeMaxM: { punch: 0.35, elbow: 0.6, finisher: 0.45, kick: 0.4 }`, `stanceHoldSec: 2.5`, `recoverySettleSec: 0.18`.

**C-02 `src/strike-motion.ts` (new, ~90 lines), pure:**
```ts
export type StrikeStage = 'none' | 'anticipation' | 'snap' | 'hold' | 'recovery';
export const CHAIN_DELAY = { pelvis: 0, spine: 0.15, shoulder: 0.3, distal: 0.45 } as const;
export interface StrikeKinematics { stage: StrikeStage; stageT: number; progress: number }
export function strikeKinematics(state: CombatState): StrikeKinematics;
// anticipation: stageT = windup t; snap: stageT = activeT / strikePeakFraction;
// hold: stageT = (activeT - peak) / (1 - peak); recovery: recovery t; none: 0.
// progress = elapsed / (windup + active + recovery) durations for the current action, 0..1.
export function chainExtension(snapT: number, delay: number): number; // easeOutExpo(clamp((snapT - delay)/(1 - delay)))
export function coil(anticipationT: number): number; // sin(t·π/2)
```

**C-03 `src/characters/locomotion.ts` (new, ~120 lines), pure:**
```ts
export interface StrideState { phase: number }           // 0..2π, one cycle = two steps
export function cadence(v: number): number;              // clamp(1.8 + 0.3v, 1.8, 5.0) steps/s
export function dutyFactor(v: number): number;           // clamp(0.62 − 0.05(v − 1.5), 0.19, 0.62)
export function advanceStride(s: StrideState, v: number, dt: number): void; // phase += π·cadence(v)·dt (cycle = 2/cadence s)
export function legAngles(phase: number, v: number, legLen: number): { thigh: number; knee: number };
// Per leg (right leg phase offset π): stance occupies 2π·duty of the cycle, so T_stance = 2·duty/cadence
// and no-slip half-travel S = v·duty/cadence. Stance u ∈ [0,1]: forward offset z = lerp(+S, −S, u),
// thigh = asin(clamp(z/legLen, −0.95, 0.95)) about local X; swing (remaining 2π·(1−duty)): thigh eases
// back to +S with knee lift = −(0.35 + 0.05v)·sin(π·u). legLen = HIPS_HEIGHT 0.94.
```
Numeric check of these constants (v ∈ [0, 16]): max `S / legLen = 0.72` at 5 m/s (thigh ≤ 46°), so the `asin` clamp never engages in range; contact time 551 ms at 1.5 m/s, 177 ms at 7 m/s, 76 ms at 16 m/s.
Pelvic sway `hips.z = ±0.06·amp`, counter-arm swing `= −0.9·thigh`.

**C-04 `src/characters/coat-cloth.ts` (new, ~260 lines):**
```ts
export interface CoatCloth { pos: Float32Array; prev: Float32Array; cols: 16; rows: 7; mesh: Mesh; accumulator: number }
export interface ClothStepInput {
  velocityLocal: Vector3; accelLocal: Vector3; yawRate: number; // root frame
  flight: number; legCapsules: readonly Capsule[]; pins: Float32Array; // row-0 positions, root frame
}
export interface Capsule { a: Vector3; b: Vector3; r: number }
export function createCoatCloth(material: Material): CoatCloth;
export function stepCoatCloth(c: CoatCloth, input: ClothStepInput, dt: number): void;
export function writeCoatGeometry(c: CoatCloth): void; // positions → attribute, computeVertexNormals
export function resetCoatCloth(c: CoatCloth, pins: Float32Array): void; // rest drape below pins, prev = pos, accumulator 0
```
`yawRate` = wrapped root-yaw delta (`atan2(sin Δ, cos Δ)`) / dt, clamped to `±20 rad/s`; it **excludes** `bodyYaw` because pins come from `hips` (under `body`), so body spin already moves the pins and produces real flare/whip in root space; the `−2π → 0` wrap leaves the hips matrix unchanged. `accelLocal` = Δ`velocityLocal`/dt clamped to `|a| ≤ 60`, and treated as 0 when `|Δv| > 30 m/s` in one frame (respawn/reset discontinuity). `resetCoatCloth` is called on actor creation and by `NeoView.reset()` (S-11).
Rules: simulated in actor-root space; 16 columns around a waist ellipse (rx 0.2, rz 0.14) leaving a 30° front split (no horizontal link between the two front columns); 7 rows, segment 0.113 m; fixed substep 1/120 s, ≤ 4 substeps/frame, `dt ≤ 0` → no-op. Forces: gravity −9.81; drag `6·(w − v_p)` with relative wind `w = −velocityLocal` soft-capped `25·tanh(|w|/25)`; inertia `−0.3·accelLocal` (|a| ≤ 60); centrifugal `yawRate²·r_xz` outward; flutter lateral `40·flight·sin(phase + 1.7c + 0.9r)`. Constraints ×4: vertical distance = rest; horizontal max-distance = rest·(1 + 0.15·row/6); pins hard; capsule pushout (thighs r 0.1, calves 0.085, hip r 0.18 for rows 1–2); per-substep displacement ≤ 0.25 m. Mesh is a child of `root`, `castShadow`, material = Neo coat clone with `side = DoubleSide` added to the actor's `dedicated` list.

**C-05 `src/characters/martial-arts.ts` (new, ~320 lines):** `applyMartialArtsPose(pose: Pose, ctx: MartialContext): void` where `MartialContext = { combat: CombatState; kin: StrikeKinematics; stanceActive: boolean; bulletTime: boolean; forwardMove: number; strafeMove: number }`. Sign convention (from `solvePose`): `+x` on arm/upLeg raises forward; `+x` spine leans back; `+y` twists to Neo's left (brings right shoulder forward); `pose.bodyYaw` rotates the whole body. Pose tables (coil → peak; unlisted joints = stance):

| Move | Coil | Peak |
|---|---|---|
| stance | — | hips y −0.6; neck y +0.45; leftArm x 1.0; leftForeArm 0.6; rightArm x 0.7 z 0.25; rightForeArm 2.0; leftUpLeg x 0.3; rightUpLeg x −0.15; legs x −0.45; hipsOffset y −0.06; grip [0.2, 0.7] |
| 1 jab (L) | hips y −0.5; leftArm 1.0; leftForeArm 1.3 | hips y −0.75; spine y −0.1; chest z 0.08; leftArm x 1.55; leftForeArm 0.05; rightLeg y 0.25; grip L 1 |
| 2 cross (R) | hips y −0.75; spine y −0.1 | hips y 0.25; spine y 0.25; chest y 0.15; rightArm x 1.55 z 0; rightForeArm 0.05; rightLeg y 0.6; rightUpLeg y 0.3; hipsOffset z −0.08; grip [0.8, 1] |
| 3 elbow (L) | hips y −0.3; spine y 0.1 | hips y −0.75; spine y −0.3; chest y −0.2 (Δ = −1.05); leftArm x 1.5 z −1.35; leftForeArm 2.4; leftUpLeg x 0.55; hipsOffset z −0.22 |
| 4 back-fist (R) | hips y 0.4 | bodyYaw −2π (direct write in snap/hold; on recovery entry the **stored** `bodyYaw` is wrapped into `[−π, π]`, i.e. −2π → 0, before any damping; all `bodyYaw` damping uses shortest-angle delta); neck y leads by 0.2 snapT, clamp ±1.2; rightArm x 1.4 z 1.3; rightForeArm 0.2 |
| push kick (R) | rightUpLeg x 1.7; rightLeg −2.0 | rightUpLeg 1.45; rightLeg −0.05; spine x 0.38; hipsOffset z 0.04; leftLeg −0.25 |
| roundhouse (R) | rightUpLeg x 1.3 z 0.6; rightLeg −2.1; bodyYaw 0.4 | bodyYaw 1.57; leftLeg y −0.79 (135° plant pivot); rightUpLeg x 1.5 z 1.2; rightLeg −0.1; spine z −0.5; leftArm x −0.4 z −0.6 |
| guard | — | hips y −0.35; leftArm x 1.25 z 0.15; leftForeArm 1.35; rightArm x 0.9 z 0.1; rightForeArm 1.9; head x 0.1; grip [0.3, 0.5] |
| parry (p = 1 − parryFlashTimer/0.28) | guard | leftArm z 0.35; leftForeArm 1.1; grip L 0; hipsOffset x 0.08; spine z 0.15; head z −0.1 |
| BT dodge | — | spine x 0.35 + 0.35·clamp(−forwardMove); body lean z −0.55·strafe; arms x −0.5, z ∓0.9; limb damping λ 7 |

Value at time: anticipation `lerp(stance, coil, coil(t))`; snap per joint `lerp(coil, peak, chainExtension(snapT, delay(joint)))` with delay groups hips/hipsOffset/bodyYaw = pelvis, spine/chest/neck/head = spine, arm/upLeg = shoulder, foreArm/leg/grip = distal; hold = peak; recovery target = stance (spring). Finisher uses `COMBAT.comboSteps` (4).

**C-06 `src/strike-lunge.ts` (new, ~80 lines):**
```ts
export interface StrikeLunge { dirX: number; dirZ: number; remaining: number; speed: number }
export function createStrikeLunge(): StrikeLunge; // remaining 0
export function planStrikeLunge(l: StrikeLunge, o: { pos: Vector3; yaw: number; attack: 'punch' | 'kick'; comboStep: number; targets: readonly MeleeTarget[] }): void;
export function stepStrikeLunge(l: StrikeLunge, pos: Vector3, world: World, radius: number, dt: number): void;
```
Plan: forward `(−sin yaw, −cos yaw)`; nearest target with planar `cos ≥ COMBAT.meleeCosHalfAngle` and surface distance ≤ the attack's sweep range (`COMBAT.meleeRange` / `COMBAT.kickRange`, same as `sweepMeleeHit`); `remaining = target ? clamp(surface − gap, 0, max) : 0.5·max`; `speed = remaining / (activeSec·strikePeakFraction)`. `export function cancelStrikeLunge(l): void` sets `remaining = 0`. Step: `d = min(remaining, speed·dt)`, move, `resolveCollisions(world, pos, radius)`, `remaining −= d`.

**C-07 asset contracts (`src/characters/asset-loader.ts`):**
```ts
export const NEO_CLIP_NAMES = ['idle','combat_idle','walk','run','jab','cross','elbow','hook','kick_push','kick_roundhouse','guard','parry','fly_hover','fly_fast'] as const;
export type NeoClipName = (typeof NEO_CLIP_NAMES)[number];
export function parseNeoClipEntries(entries: readonly string[]): NeoClipName[]; // matches /^neo\/anims\/([a-z_]+)\.glb$/i
export const ROOT_POSITION_TRACK = /^(?:mixamorig\d*[:_]?)?Hips(?:_\d+)?\.position$/i;
export function stripRootMotion(clip: AnimationClip): AnimationClip;
// Clone; for each track matching ROOT_POSITION_TRACK: vertical axis = argmax(|key0.x|, |key0.y|, |key0.z|)
// (Y for standard exports, Z for Blender armatures that keep a 90° X parent); every key's two other axes
// are set to key0's values; the vertical axis is kept. Other tracks are copied unchanged; input not mutated.
// Names: GLTFLoader 0.186.1 names nodes via createUniqueName → sanitizeNodeName (GLTFLoader.js:3759, :4357)
// and builds track names from node.name (:4583), so `mixamorig:Hips` arrives as `mixamorigHips`; the regex
// also accepts raw `:` / `_` forms, numbered rigs (`mixamorig1`), unprefixed `Hips`, and `_N` dedupe suffixes.
// LoadedCharacterAsset gains: clips?: Partial<Record<NeoClipName, AnimationClip>>
```
Clip load failure → `pack.errors.push({ role: 'neo', message: 'clip <name>: <msg>' })`.

**C-08 `src/characters/neo-animation.ts` (new, ~180 lines):** `selectNeoClip(input, combat, kin, stanceActive): NeoClipName`; `FALLBACK: Record<NeoClipName, NeoClipName[]>` (e.g. `kick_roundhouse → [kick_push, combat_idle, idle]`, `hook → [cross, jab, combat_idle, idle]`, `fly_fast → [fly_hover, idle]`, `run → [walk, idle]`, `parry → [guard, combat_idle, idle]`); `createNeoClipPlayer(root, clips)` → `{ update(name, kin, speed, dt): boolean }` returning `false` when no clip in the chain exists (caller drives procedural bones). Strike clips scrubbed (D-11): `loop = LoopOnce`, `clampWhenFinished = true`, `paused = true`, and `action.time = min(progress, 0.999)·clip.duration` set **before** `mixer.update(dt)` (a paused action gets `_effectiveTimeScale = 0`, `AnimationAction.js:407/675`, so time is not double-advanced while `_updateWeight` still runs the crossfade); on fading to a locomotion/idle clip set `paused = false` and `reset()` that clip's action; locomotion `timeScale = clamp(speed / nominal, 0.5, 2.5)` (walk 1.5, run 4.0 m/s). Bullet Time scaling comes from `rigDt` (already `dt × timeScale.player`); no extra scaling.

**C-09 Pose shape (`src/characters/pose.ts`, new, ~70 lines):** moved from `human-rig.ts`: `JointKey`, `Euler3`, `Pose`, `createPose`, `set`, `blendTo`; `Pose` replaces `hipsY` with `hipsOffset: Euler3`, adds `bodyYaw: number`, `grip: [number, number]`. `HumanoidPoseInput` gains `vel?: Vector3` (world). `HumanoidActor.coat: CoatPhysicsState` → `coat: CoatCloth | null`.

**C-10 `CombatState` additions (`src/combat.ts`):** `kickVariant: 'push' | 'roundhouse'` (init `'push'`), `lastKickVariant: 'push' | 'roundhouse' | null` (null), `kickChainTimer: number` (0), `pendingHitStop: boolean` (false).

# Part B — Do

## 5. Baseline and preflight

- **Baseline gate:** the 12 uncommitted files must be committed (by the engineer) before S-01; then record the new commit here. Uncommitted overlap with `src/main.ts`, `src/simulation.ts`, `src/input.ts`, and the spec is a stop condition.
- **Anchors** (`git grep -F -c -e '<anchor>' -- <path>` → `:1`, all verified at baseline):
  `src/combat.ts`: `'export function strikeEnvelope('`, `'function tryRegisterMeleeHit('`, `'  hitStopTimer: number;'`, `'    hitStopTimer: 0,'`, `'export function updateCombat('`, `'function startAttack('`, `'    s.comboStep = 0;'` (kick branch) · `src/config.ts`: `'  hitStopSec: 0.06,'` · `src/simulation.ts`: `'      onHit: (hit) => {'`, `'    sim.prevNeoPhase = combat.phase;'` · `src/rig.ts`: `'const env = strikeEnvelope(combat);'`, `"const kickTarget = combat.action === 'kick'"` · `src/characters/human-rig.ts`: `'export function stepCoatPhysics('`, `'function solvePose('`, `'const clip = cloned.animations[0];'` · `src/characters/human-mesh.ts`: `'  if (hasCoatTails) {'` · `src/characters/materials.ts`: `'function createMaterialSet('`, `'const NEO_PALETTE: Palette = {'` · `src/characters/asset-loader.ts`: `'const MIXAMO_BONES: Record<string, MixamoBoneKey | undefined> = {'`, `'export async function loadCharacterAssets('` · `vite.config.ts`: `'const entries = existsSync(modelsDir) ? readdirSync(modelsDir) : [];'` · `src/main.ts`: `'neoView.applyLoadedAsset(pack.models.neo, envMap, envIntensity);'`, `'    agentRenderer.reset();'` · `src/characters/neo-view.ts`: `'    applyLoadedAsset(asset, env, intensity) {'` · `src/characters/characters.test.ts`: `"describe('stepCoatPhysics', () => {"` · spec: `'R-17 Realistic humans'`.
- **Commands:** `pnpm check` (`tsc --noEmit && biome check . && vitest run src`), `pnpm exec vitest run <path>`, `pnpm build && pnpm test:e2e`, `pnpm dev`. There is no `pnpm test` script.
- **Dependencies (no additions):** `three 0.186.1` — `LatheGeometry`, `CapsuleGeometry`, `AnimationMixer` (`timeScale`, `AnimationMixer.js:49`), `AnimationAction.crossFadeTo(fadeIn, duration, warp)` (`AnimationAction.js:369`), `PropertyBinding.sanitizeNodeName` strips `[ ] . : /` (`PropertyBinding.js:185`) and `GLTFLoader` applies it to node names at load (`createUniqueName`, `GLTFLoader.js:3759`, used at `:4357`; tracks named from `node.name`, `:4583`), `AnimationAction.paused` → `_effectiveTimeScale = 0` (`AnimationAction.js:407`), `GLTFLoader.loadAsync`.
- **Measure baseline:** Neo procedural `hasCoatTails`: **29 meshes / 5066 tris**; civilian preset[0]: **26 meshes / 5030 tris** (recorded 2026-12-17 @ `3662904`).
- **Pre-existing failures:** `tsc` + vitest `151` pass. `pnpm check` red on biome format only: `.agents/skills/*`, `AGENTS.md`, `GEMINI.md`, and one `src/agents/agent-ai.test.ts` format (pre-commit baseline). Product anchors all `:1`; `three` `^0.186.1`.

## 6. Steps

### Milestone A — choreography, timing, locomotion

| Step | Purpose · File · Edit | Check |
|---|---|---|
| **S-01** · C-01 | `src/config.ts` (edit, after `'  hitStopSec: 0.06,'`): add C-01 keys. | `pnpm exec tsc --noEmit` passes |
| **S-02** · R-02, D-03, D-04, C-10 | `src/combat.ts`: add C-10 fields + init. `startAttack` kick branch: `kickVariant = kickChainTimer > 0 && lastKickVariant === 'push' ? 'roundhouse' : 'push'`. Kick recovery end: `lastKickVariant = kickVariant; kickChainTimer = COMBAT.comboWindowSec`. Timer decrements with the others; at 0 → `lastKickVariant = null`. `tryRegisterMeleeHit`: on hit set `pendingHitStop = true`. After the phase loop and on `active → recovery`: if `pendingHitStop` and (`phase === 'active' && phaseTime ≥ strikePeakFraction·phaseDuration` or just left active) → `hitStopTimer = COMBAT.hitStopSec; pendingHitStop = false`. Preserve `strikeEnvelope`, parry path. | New `combat.test.ts` cases: (a) landed punch: `hitStopTimer === 0` right after registration, `=== 0.06` once `phaseTime ≥ 0.74·active`; (b) whiff → stays 0; (c) single 0.2 s step through active → hit-stop still fires; (d) kicks: push, roundhouse, push within window; push after window expiry. Existing combat tests unchanged and green. |
| **S-03** · C-02, R-01, R-03 | `src/strike-motion.ts` (new) per C-02. | `src/strike-motion.test.ts` (new): stage boundaries at windup/active/peak/recovery; `chainExtension(0.3, 0.3) = 0`, `(1, d) = 1`, monotone; pelvis ≥ spine ≥ shoulder ≥ distal at every snapT. |
| **S-04** · C-09 | `src/characters/pose.ts` (new); move pose helpers out of `human-rig.ts`; `hipsY` → `hipsOffset[1]`. | `pnpm check` green, no behavior change (existing humanoid tests pass). |
| **S-05** · C-03, R-06, R-07 | `src/characters/locomotion.ts` (new); `human-rig.ts` replaces `rig.clock` stride with `StrideState` + `legAngles`; keep `clock` for breath/flail; add launch tuck (R-07). | `locomotion.test.ts` (new): for v ∈ {1.15, 1.5, 5, 7, 16}, numerically differentiate the planted foot's forward (Z) position + body travel over stance → mean \|slip\| ≤ 0.05·v; for v ∈ [0, 16] step 0.25: `legAngles` never `NaN` and `S/legLen ≤ 0.75`; stance spans 2π·duty of the cycle. |
| **S-06** · C-05, R-04, R-05, D-10 | `src/characters/martial-arts.ts` (new) per C-05; `human-rig.ts#solvePose` delegates combat/guard/parry/BT-dodge/stance to it; stance timer `NEO_STANCE_HOLD_SEC` in rig state; damping: anticipation λ 40, snap/hold direct write, recovery λ = 3 / `recoverySettleSec`; `bodyYaw` applied to `body.rotation.y` additively (wrapped); hit-stop vibration per R-02 (from `combat.hitStopTimer`, post-damp, runs when `dt === 0`; the previous frame's offset is subtracted first); stored `bodyYaw` wrap per C-05. Move `stepCoatPhysics` untouched for now. `human-rig.ts` ≤ 350 lines. | `characters.test.ts` new cases: jab peak `leftArm.x ≥ 1.45` and `hips.y` more negative than coil; elbow Δ torso yaw = −1.05 ± 0.05; back-fist `bodyYaw` reaches −2π at hold, the stored value is 0 on the first recovery frame, and \|`body.rotation.y`\| decreases monotonically through recovery (no reverse spin); with `dt = 0` and `hitStopTimer` 0.06 → 0.03 → 0 the distal joint offset is non-zero, then 0; roundhouse `bodyYaw ≈ 1.57`; at snapT = 0.3 hips moved > 50 % while forearm < 10 % (chain order). |
| **S-07** · R-14 | `src/rig.ts#applyActionPose`: replace `strikeEnvelope` reads with `chainExtension(kin.stageT, CHAIN_DELAY.distal)` during snap, 1 in hold, `1 − recovery spring` after; step 4 → right back-fist sweep `px 0.22 → −0.05`; kick roundhouse: leg group `rotation.y 1.2 → 0`. | Manual M-1: FP and TP peak on the same frame (frame-step with DevTools paused at 0.25× Bullet Time). `pnpm check` green. |
| **S-08** · R-05 | `src/main.ts` passes `vel: state.vel` in `neoView.update` input. | `pnpm check`; milestone A review. |

### Milestone B — anatomy, materials, cloth

| Step | Purpose · File · Edit | Check |
|---|---|---|
| **S-09** · R-08, D-08 | `src/characters/human-mesh.ts`: lathe torso/trousers, head sculpt, heeled boots, coat upper (collar, seam, buttons, sleeves); hands → new `src/characters/human-hands.ts` (open + fist merged geometries, returns two meshes per hand); joints gain `handOpen/handFist` refs (the +2 meshes per hand pair are the R-08 headroom). Every new head-sculpt part and coat-upper detail (collar, seam, 6 buttons, sleeves) is merged via the existing `addMerged` per (bone, material), adding no mesh beyond one per new material on a bone. Remove rigid coat panels when S-11 lands (keep until then). | Test: procedural Neo triangles ≤ 8 000, meshes ≤ baseline + 4, civilian meshes ≤ civilian baseline + 4; civilians/agents build without error. |
| **S-10** · R-10, D-09 | `src/characters/materials.ts`: Neo-only overrides after `createMaterialSet` for `neo` (R-10 values); civilian/agent sets unchanged. | Existing material tests + new asserts on Neo `sheen === 0.45` and a civilian preset unchanged (`0.22`). |
| **S-11** · C-04, R-09 | `src/characters/coat-cloth.ts` (new); `human-rig.ts`: remove `CoatPhysicsState`, `stepCoatPhysics`, panel driving; when `hasCoatTails && !loadedAsset` create cloth, compute pins from `hips.matrixWorld` relative to root after `root.updateWorldMatrix(true, true)`, leg capsules from upLeg/leg joints, `velocityLocal` = `vel` rotated by −yaw, `yawRate`/`accelLocal` per C-04 (root yaw only, clamped); skirt material clone added to `dedicated`. `HumanoidActor` gains `reset(): void` (cloth `resetCoatCloth`, stance timer 0, trail cleared, stored `bodyYaw` 0); `src/characters/neo-view.ts` exposes `reset()` → `actor.reset()`; `src/main.ts` re-enter handler calls `neoView.reset()` after `'    agentRenderer.reset();'`. `human-mesh.ts`: drop panel boxes. | Replace `describe('stepCoatPhysics')` with `describe('coat cloth')` (R-09 replaces that contract): no particle inside capsules after 120 steps at rest, running 12 m/s, falling −30 m/s, root yaw 4π/s, and a body-only spin (`bodyYaw` −2π over 52 ms then wrap to 0); max particle speed stays < 40 m/s through the wrap frame; vertical segments within ±10 %; running → mean bottom-row Z > rest Z + 0.15 (trails back); `velocity` 16 → 0 in one frame → no particle moves > 0.25 m that frame; `dt = 0` → positions unchanged; `reset()` → rest drape, `prev === pos`; shadow-only hides skirt (`colorWrite false`). |
| **S-12** · R-12 | `src/characters/strike-trail.ts` (new, ~110 lines): 10-sample ribbon between proximal/distal joint points (knee→foot, elbow→fist), `MeshBasicMaterial({ color: 0x0b0f0d, transparent: true, opacity: 0.22, depthWrite: false })`, recorded in snap/hold for kicks + finisher, fades over 120 ms real time, hidden unless `renderMode === 'visible'`. Samples are stored in **world space** (from joint `matrixWorld`) and converted each frame into the mesh's parent space via `root.matrixWorld` inverse, so lunges/turns leave a true arc; all samples are cleared when a new strike starts (`combat.phase` enters `windup`) or the limb changes. Owned by `human-rig.ts` for Neo only (`hasCoatTails`). | Test: emits geometry only for kick/finisher stages; opacity 0 after 0.12 s; hidden in shadow-only; finisher → kick clears samples (no segment joins hand to foot); moving root 1 m between samples keeps earlier samples at their world positions. GTAO excludes it automatically (transparent, spec §Invariants). |
| **S-13** · NF-01 | Manual M-3, M-4 (Day/Night × TP, cloth timing sample). | Milestone B review. |

### Milestone C — mocap clips

| Step | Purpose · File · Edit | Check |
|---|---|---|
| **S-14** · D-06 | `vite.config.ts`: entries = top-level names where `statSync(...).isFile()` + `neo/anims/<name>` for files in `public/models/neo/anims` if it exists. Watcher unchanged (recursive). | `pnpm build && pnpm test:e2e` with no `public/models/` → green; with only `public/models/neo/anims/jab.glb` (dummy) → no request for `/models/neo.glb` (network panel, M-5). |
| **S-15** · C-07 | `src/characters/asset-loader.ts`: C-07; load clips (in parallel) only when `neo` role present; `stripRootMotion` applied. | Tests: `parseNeoClipEntries(['neo/anims/jab.glb','neo/anims/foo.glb','jab.glb'])` → `['jab']`; `ROOT_POSITION_TRACK` matches `mixamorigHips.position`, `mixamorig:Hips.position`, `mixamorig1Hips.position`, `mixamorig_Hips.position`, `Hips.position`, `mixamorigHips_1.position`, and rejects `mixamorigSpine.position`, `mixamorigHips.quaternion`; `stripRootMotion` on a Y-up track (key0 y = 1.0) freezes X/Z and keeps Y, on a Z-up track (key0 z = 100) freezes X/Y and keeps Z; other tracks identical; input not mutated; failing clip loader → `pack.errors` entry, model still loaded; absent `neo.glb` → zero clip loads. |
| **S-16** · C-08, D-07, D-11 | `src/characters/neo-animation.ts` (new); `human-rig.ts` replaces `const clip = cloned.animations[0];` block: if `asset.clips` non-empty use the clip player, else preserve existing embedded-clip behavior; player returns `false` → existing procedural bone drive. | Tests with synthetic `AnimationClip`s on a bone hierarchy: selection table (guard → `guard`; missing `kick_roundhouse` → `kick_push`); crossfade durations 0.08 / 0.2; strike action `paused === true` and `action.time === progress·duration` after `mixer.update(1/60)` (not advanced by dt), and it does not reset at progress 1; returning to `idle` leaves the idle action `paused === false`; no clips at all → procedural path. |
| **S-17** | `src/main.ts` unchanged behavior for warnings (`pack.errors` → `console.warn`). Manual M-5 with real Mixamo files. | Milestone C review. |

### Milestone D — lunges, docs

| Step | Purpose · File · Edit | Check |
|---|---|---|
| **S-18** · C-06, R-11 (delivered by the 2026-12-22 stunt plan) | `src/strike-lunge.ts` (new). | `strike-lunge.test.ts`: target 1.9 m (radius 0.42) → 0.35 m jab; target 0.7 m → 0 m; whiff → 0.175 m; wall 0.2 m ahead → final pos outside box (via `resolveCollisions`); `dt` split sums to `remaining`. |
| **S-19** · R-11 (delivered by the 2026-12-22 stunt plan) | `src/simulation.ts`: `sim.lunge = createStrikeLunge()` (reset in `resetSimulation`); after `updateCombat`, on `prevNeoPhase === 'windup' && combat.phase === 'active' && player.mode === 'ground'` → plan; if `player.mode !== 'ground' \|\| combat.phase !== 'active'` → `cancelStrikeLunge`; else `stepStrikeLunge(sim.lunge, player.pos, world, PLAYER.radius, playerDt)`. Insert before `'    sim.prevNeoPhase = combat.phase;'`. | `simulation.test.ts` new cases, using a local helper `stepWithHitStop(sim, dt, input)` that calls `tickHitStop(sim.combat, dt)` while `hitStopTimer > 0` and otherwise `stepSimulation` (mirrors `main.ts`): grounded jab with Agent 1.9 m ahead → hit registered, Neo moves 0.35 ± 0.01 m (lunge completes after the hit-stop), never within 0.4 m of the Agent surface; Agent at 3.0 m (outside `meleeRange` 2.6 + radius) → whiff lunge 0.175 m, no hit; jumping mid-snap → lunge stops; reset clears it. Pre-check (verified at rev 2): no existing `simulation.test.ts` case lands a Neo strike (`punch: true` / `kick: true` absent), so none can deadlock. |
| **S-20** · §9 | Distill into spec + ADR 0004 (below). | Doc review. |
| **S-21** | Full verification matrix + `review-change` on the branch; delete this plan. | `pnpm check`, `pnpm build && pnpm test:e2e` green. |

## 7. Verification matrix

| R | Scenario | Expected | Where | Step |
|---|---|---|---|---|
| R-01/R-03 | stage + chain order | monotone chain, correct boundaries | `src/strike-motion.test.ts` | S-03 |
| R-02 | landed / whiff / overflow | 0.06 at peak / none / fires on exit | `src/combat.test.ts` | S-02 |
| R-04 | silhouettes | asserts in S-06 | `src/characters/characters.test.ts` | S-06 |
| R-04 kicks | alternation + expiry | push, roundhouse, push; push after window | `src/combat.test.ts` | S-02 |
| R-06 | v = 1.5/7/16 | slip ≤ 5 % | `src/characters/locomotion.test.ts` | S-05 |
| R-08 | budget | ≤ 8 000 tris, ≤ baseline + 4 meshes | `characters.test.ts` | S-09 |
| R-09 | rest/run/fall/spin/dt 0 | no capsule penetration, ±10 % lengths | `characters.test.ts` | S-11 |
| R-10 | Neo vs civilian | 0.45 vs 0.22 sheen | `characters.test.ts` | S-10 |
| R-11 | target/near/whiff/wall/air | 0.35 / 0 / 0.175 / outside box / none | `strike-lunge.test.ts`, `simulation.test.ts` | S-18/19 |
| R-12 | stage gating, fade, shadow-only | per S-12 | `characters.test.ts` | S-12 |
| R-13 | parse, strip, fallback, errors | per S-15/S-16 | `characters.test.ts` | S-15/16 |
| NF-02 | absent models, prod build | 0 requests/404/errors | `e2e/smoke.spec.ts` (unchanged) | S-14, S-21 |
| Preserve | `strikeEnvelope`, parry hit-stop, combat durations | existing tests unchanged | `combat.test.ts`, `simulation.test.ts` | every step |

**Manual (TP via `V`, Day/Night via `N`, in `pnpm dev`):** M-1 FP/TP frame alignment at 0.25× Bullet Time; M-2 four combo hits, both kicks, guard, parry read as hip-first full-body motion (tune C-05 within ±25 %); M-3 coat flares on roundhouse/spin/flight without leg clipping, fabric folds catch rim light Day and Night; M-4 NF-01 60 s median ≥ 55 FPS + `stepCoatCloth` ≤ 0.3 ms; M-5 Mixamo drop-in: `neo.glb` + clips switch to mocap with no code edit, deleting one clip falls back silently, root drift absent; M-6 sprinting feet don't skate (procedural).

## 8. Stop conditions

Anchor count ≠ 1 or baseline moved under a touched file (including the uncommitted 12); `three` ≠ 0.186.1 or a cited API differs; any existing test fails for a reason other than the contracts explicitly replaced here (only `describe('stepCoatPhysics')` is replaced, in S-11); triangle budget unreachable without dropping R-08 features; NF-01 median < 55 FPS after M-4; a product decision not covered by D-01..D-12. Deviations are recorded against step IDs.

### Deviations

- **S-09 / D-08:** `src/agents/agent-render.test.ts` hidden-mesh expectation changed from `1` / `0` to `FIST_MESHES + 1` / `FIST_MESHES` (2 fist meshes stay hidden at grip &lt; 0.5; pistol is the aiming hide). Same contract, updated count for dual hand variants.
- **S-05 / R-06:** rendered stride uses `MESH_LEG_LEN` (0.86 = thigh 0.44 + shin-foot 0.42) instead of `HIPS_HEIGHT` 0.94 so `legAngles` matches the procedural bone chain; pure `locomotion.test.ts` still uses `LEG_LEN` 0.94. Legs and hips position write directly (no damp) so stance feet keep ≤5 % slip.

## 9. Durable doc target

- `docs/specs/matrix-sandbox.md`: rewrite **R-17** (*Rig*: kinetic-chain stages, C-05 move list, stance, no-slip stride; *Coat*: Verlet skirt replaces `stepCoatPhysics`; *Materials*: Neo values R-10; *Optional `.glb`*: `neo/anims/` clips, fallback chain, root strip, scrubbed strikes); update **R-14** (shared `strikeKinematics`, back-fist, roundhouse leg); add **R-34** hit-stop on landed hits at snap peak, **R-35** kick alternation, **R-36** micro-lunge, **R-37** strike trails, **R-38** humanoid triangle budget (R-32 HUD and R-33 dummy removal already exist; S-20 re-checks the highest `R-xx` before writing); `COMBAT` config table rows for C-01; behavioral home `src/characters/martial-arts.ts`.
- `docs/adr/0004-neo-martial-arts-and-cloth.md` (new): D-02, D-03, D-05, D-06, D-07, D-10, D-11 with rejected alternatives (gameplay retune, pose-only hold, velocity impulse, `neo/mesh.glb` layout, unverified retarget).
