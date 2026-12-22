# Original stunt hero with realistic wire-fu movement

Level: L3 (full template, handoff to Sonnet) · Status: ACCEPTED rev 6 by the engineer, 2026-12-22 · rev 7 adds execution notes only, no change to behavior or contracts · Revised 2026-12-22 after three rounds of independent review (§10)
Baseline: `main` @ `60e2634`. Game files are identical to `5097123`. Untracked: `docs/plans/2026-12-22-living-new-york.md`.
Durable doc target: `docs/specs/matrix-sandbox.md` + new `docs/adr/0006-stunts-and-original-hero.md`
Working copy: `docs/plans/2026-12-22-original-stunt-hero.md`.

**Up front:** the hero and choreography are original, not Neo or recreated film scenes. The existing Neo code stays and remains selectable.

# Part A — Why

## 1. Outcome, scope and risks

The player can jump, wall-run, fly and strike, but has no acrobatic movement: no flips, rolls or slides. This adds six chainable stunts, a strike lunge and an original hero, in three milestones that each end green.

- **R-01 Trigger:** non-repeat `KeyC` outside flight starts the stunt chosen by C-03. In flight `KeyC` still only descends.
- **R-02 Travel:** each stunt moves the hero per C-04 and never ends inside a wall.
- **R-03 Chaining:** a press in the last 35% of a stunt is never lost silently; C-03 picks what follows. Holding sprint, slide chains into slide. Jump cancels a ground stunt from 60% onward.
- **R-04 Strikes:** strikes pressed mid-stunt are held and fire when it ends. No stunt, including a landing roll, starts during a strike's windup or active phase.
- **R-05 Sweep hit:** the sweep hits every Agent within 2.0 m (planar surface distance) once, for kick damage.
- **R-06 Low profile:** a bullet at 1.3 m misses a slide, roll or sweep in its middle 70% and hits a standing hero.
- **R-07 Lunge:** grounded strikes step toward the nearest valid target per C-06. Hit results do not change.
- **R-08 Motion:** flips turn about the hips. One stunt interrupting another never snaps the body. In ground stunts the lowest mesh vertex stays within 3 cm of the ground for p 0.12 to 0.88.
- **R-09 Hero:** Vesper Kade is the default. `KeyK` switches to the existing character and back.
- **R-10 Camera:** flips never roll or spin the camera. The first-person eye dips smoothly in low stunts, also when a stunt is cut short, and never goes below 0.1 m.

**Preserve:** jump, wall-run, flight, strike timing, parry timing, Bullet Time, the 120 Hz step, `neo.glb` support, every existing test.

**Constraints:**
- With 4 Agents, 20 civilians, night and rain, 60 s of chained stunts → median FPS ≥ 55 (`POST.fpsFallbackThreshold`). Traded off: exact ground contact reads every hero vertex each frame, only while a ground stunt runs or fades.
- No new dependency and no external request.

**Non-goals:** low profile against Agent melee; jacket cloth; vaulting (the world has only tall buildings); imported clips; the rest of the December 17 plan.

**Risks:** local and reversible, no data, no rollout steps. The Living New York plan also edits `simulation.ts`, `main.ts` and the docs; do not build both at once. It already claims ADR 0005 and spec R-39 to R-51, so this plan starts at ADR 0006 and R-52. Motion quality is unknown until a person sees it (S-11).

## 2. Before → after

- **Before (observed):** sprinting and pressing C sets `Intent.descend`, which `src/player.ts#updateFlying` alone reads. Nothing happens on the ground, and `src/projectiles.ts#segmentPlayerHitT` tests a fixed 1.85 m height, so a chest-high bullet hits.
- **After:** `src/input.ts` queues `stunt`; `updatePlayer` selects `slide`; the hero travels 8.05 m in 0.7 s; `simulation.ts` passes a 0.8 m hit height, so the bullet passes over; the rig draws the slide with its lowest vertex on the street.
- **Wall ahead:** `resolveCollisions` stops travel; the stunt plays out in place.
- **Slides off a roof:** the stunt ends, mode becomes `air`, velocity is kept. A queued press becomes an aerial twist.
- **Lands mid-twist:** the twist ends and the rig eases upright. A queued press becomes a landing roll.
- **Twist finishes in the air with a press queued:** the press arms a landing roll for touchdown.
- **Lands during a strike's windup or active phase:** an armed roll is discarded.
- **Wall ends on the same step as C in a wall-run:** the flip leaves along the same fallback direction the wall-jump uses.
- **Dies mid-stunt:** only about 0.3 s of game time passes before the simulation freezes, so the stunt may not finish. The stunt pose fades out over `STUNT.poseFadeSec` of game time while the death tilt takes over.
- **Reset:** clears all stunt, lunge and buffered-strike state.
- **Behavioral home:** `src/player.ts`, as ADR 0001 already says for movement. It owns which stunt starts, chaining, cancelling and landing. `src/stunts.ts` holds stunt state, timing and body profile; `src/combat.ts` owns strikes and the sweep hit; `src/characters/stunt-poses.ts` owns the look.

## 3. Decisions

- **D-01** Original hero is the default, existing character selectable (you). Affects R-09.
- **D-02** Lunge included (you). R-07.
- **D-03** MIT for code, copyright line `RazvanT`, in this plan; assets keep their own licences (you). S-15.
- **D-04** Procedural poses only. Imported clips get their own plan, because no clip has been inspected (repository constraint). Sources to start from: Quaternius libraries [1](https://quaternius.com/packs/universalanimationlibrary.html) and [2](https://quaternius.com/packs/universalanimationlibrary2.html), listed as CC0. No raw Mixamo files, film footage or ripped models.
- **D-05** Holding sprint, slide chains into slide (you). Selection therefore uses the *requested* speed, not the slowed exit speed. Cost: repeated slides stay under bullets for much of the time. R-03.
- **D-06** A press late in a twist becomes a landing roll on touchdown (you). Cost: rolls can start from a low jump. R-03.
- **D-07** The sweep deals kick damage to all Agents in range (you). Cost: may need balancing. R-05.
- **D-08** Stunt state lives in `PlayerState`, so one owner moves the player. Rejected: a separate system that writes `player.pos`.
- **D-09** `blocked` is a field on `StuntState`, set by the simulation each step. Rejected: masking `intent.stunt`, which misses rolls started by landing.
- **D-10** Flips rotate the model root directly. Rejected: an extra group, which breaks tests that read `actor.root.children[0].children[0]`.
- **D-11** Ground contact uses `Box3.setFromObject(model, true)` (three 0.186.1, read in `node_modules/three/src/math/Box3.js`). Rejected: hand-placed sample points, which left up to 6.7 cm of the mesh underground in review.
- **D-12** New input fields are optional, so existing test fixtures compile unchanged.
- **D-13** Two hero views exist and one is visible. `neo.glb` loading stays untouched, so a dropped-in model shows only after pressing `K`.
- **D-14** Combat owns strike suspension through one `strikesSuspended` context field. Rejected: a second buffer in the simulation that clears and patches combat's private state.
- **D-15** Interrupted stunts carry over the previous pose, weight and rotation, and ease them out. Rejected: easing only when no stunt is active, which snapped by about 70° when a twist became a landing roll.
- **D-16** This amends spec decision Phase 2 D-03: strikes and guard stay available in every movement mode, but are suspended while a stunt plays.

### OPEN QUESTIONS
None.

## 4. Contracts

**C-01 `src/stunts.ts` (new)**
```ts
export type StuntKind =
  | 'sideRoll' | 'slide' | 'landingRoll' | 'wallFlip' | 'aerialTwist' | 'sweep';
export interface StuntState {
  kind: StuntKind | null;
  time: number;
  dirX: number;          // unit travel direction, world space
  dirZ: number;
  side: -1 | 1;          // +1 = right
  entrySpeed: number;
  queued: boolean;
  blocked: boolean;      // set by the simulation before each updatePlayer
  landingArmed: boolean;
  twistUsed: boolean;
  sweepHitDone: boolean;
}
export function createStuntState(): StuntState; // kind null, numbers 0, side 1, booleans false
export function copyStuntState(dst: StuntState, src: StuntState): void;
export function startStunt(s: StuntState, kind: StuntKind, dirX: number, dirZ: number, side: -1 | 1, entrySpeed: number): void;
export function endStunt(s: StuntState): boolean; // returns the old queued; sets kind null, time 0, queued false
export function stuntProgress(s: StuntState): number; // clamp(time / duration, 0, 1); 0 when null
export function isGroundStunt(kind: StuntKind | null): boolean; // slide, sideRoll, landingRoll, sweep
export function stuntSpeed(s: StuntState): number;     // C-04
export function stuntHitHeight(s: StuntState): number; // C-05
export function stuntEyeDrop(s: StuntState): number;   // C-05
```
- `startStunt` resets `time`, `queued`, `landingArmed` and `sweepHitDone`. It leaves `twistUsed` and `blocked` alone.
- Owner: `PlayerState.stunt`. Writers: `player.ts`; `simulation.ts` writes only `blocked` and `sweepHitDone`.
- Imports only `STUNT`, `PLAYER` and `MathUtils`. It does not choose stunts; `player.ts` does.

**C-02 `src/config.ts`, inserted before `export const FLIGHT = {`**
```ts
export const STUNT = {
  durationSec: { sideRoll: 0.55, slide: 0.7, landingRoll: 0.6, wallFlip: 0.75, aerialTwist: 0.6, sweep: 0.5 },
  sideRollDist: 3.6,
  exitSpeed: 7,
  landingRollMinSpeed: 6,
  landingArmFallSpeed: 8,
  landingArmHeight: 6,
  wallFlipOut: 6,
  wallFlipUp: 11,
  chainFrom: 0.65,
  jumpCancelFrom: 0.6,
  lowFrom: 0.15,
  lowTo: 0.85,
  hitHeight: { sideRoll: 0.9, slide: 0.8, landingRoll: 0.9, sweep: 1 },
  eyeDrop: { sideRoll: 0.8, slide: 0.9, landingRoll: 0.8, sweep: 0.5 },
  sweepRadius: 2,
  sweepHitAt: 0.35,
  sweepFootReach: 1,
  sweepHitLift: 0.3,
  poseFadeSec: 0.12,
  poseCarryEase: 14,
  eyeDropEase: 20,
} as const;
```
Also add `bodyHeight: 1.85,` to `PLAYER` after ✓ `  eyeHeight: 1.7,`. It names the standing hit height that `projectiles.ts` computes inline today.

**C-03 Selection, first match wins** (`move` is normalized; +x right, +z forward)
0. `blocked`: nothing starts.
1. Flying: nothing.
2. Wall-run: `wallFlip`; side = `wallSide < 0 ? -1 : 1` (the field also allows 0); direction = `nearestWall(...).normal`, or `-right * wallSide` when that returns null.
3. Air, `vel.y <= -8` and height above ground ≤ 6: set `landingArmed`; nothing starts yet.
4. Air, `twistUsed` false: `aerialTwist`; side −1 if `move.x < 0`, else 1; set `twistUsed`.
5. Air otherwise: nothing, except that a *queued* press sets `landingArmed`, so it is never lost.
6. Ground, sprint held and `move.z > 0`: `slide` along the wish velocity; `entrySpeed` = wish speed (16).
7. Ground, `move.x !== 0`: `sideRoll` along right × sign(`move.x`); side the same sign.
8. Ground otherwise: `sweep`; facing direction; side 1.

**Landing:** when the hero touches ground and is not `blocked`, `landingRoll` starts if `landingArmed`, or if an air stunt was active with `queued` set. It travels along horizontal velocity, or facing if that is below 0.5 m/s; `entrySpeed` = horizontal speed; side 1.
**Clearing:** `twistUsed` and `landingArmed` clear on landing, wall-run entry and flight entry.

**C-04 Speed, p = progress**
- `sideRoll`: `(3.6 / 0.55) * (π / 2) * sin(πp)`; total 3.6 m.
- `slide`: `lerp(entrySpeed, 7, p)`; total 8.05 m from 16 m/s.
- `landingRoll`: `lerp(max(entrySpeed, 6), 7, p)`.
- `sweep`: 0.
- `wallFlip`: on start `vel = direction * 6`, `vel.y = 11`, `wallSide = 0`, `wallTime = 0`, mode `air`. Then normal gravity, no steering.
- `aerialTwist`: velocity unchanged; normal gravity and steering.

**C-05 Low profile**
- Hit height is `STUNT.hitHeight[kind]` for p in [0.15, 0.85]; otherwise `PLAYER.bodyHeight`. Air stunts always use the standing value.
- Target eye drop is `STUNT.eyeDrop[kind] * sin(πp)`; 0 for air stunts and when null. The camera eases toward it (S-10).

**C-06 `src/strike-lunge.ts` (new)**
```ts
export interface StrikeLunge { dirX: number; dirZ: number; remaining: number; speed: number }
export function createStrikeLunge(): StrikeLunge; // all 0
export function planStrikeLunge(l: StrikeLunge, o: { pos: Vector3; yaw: number; attack: 'punch' | 'kick'; comboStep: number; targets: readonly MeleeTarget[] }): void;
export function stepStrikeLunge(l: StrikeLunge, pos: Vector3, world: World, radius: number, dt: number): void;
export function cancelStrikeLunge(l: StrikeLunge): void; // remaining = 0
```
- Max from `COMBAT.lungeMaxM`: kick → `kick`; punch step 3 → `elbow`; step ≥ `comboSteps` → `finisher`; otherwise `punch`.
- Target: smallest planar surface distance (centre distance − radius) with planar cosine to facing ≥ `COMBAT.meleeCosHalfAngle` and surface ≤ `meleeRange` or `kickRange`.
- With a target: direction toward it, `remaining = clamp(surface − COMBAT.lungeStopGapM, 0, max)`. Without: facing direction, `remaining = 0.5 * max`.
- `speed = remaining / (activeSec * COMBAT.strikePeakFraction)`, with `strikeActiveSec` or `kickActiveSec`.
- Step: `d = min(remaining, speed * dt)`; move; `resolveCollisions`; subtract `d`.

**C-07 `src/characters/pose.ts`:** `HumanoidPoseInput` gains `stunt?: Readonly<StuntState>`.

**C-08 `src/characters/stunt-poses.ts` (new)**
```ts
export interface StuntPose { joints: Record<JointKey, Euler3>; flip: Euler3 } // flip = [pitch, yaw, roll]
export function createStuntPose(): StuntPose;
export function sampleStuntPose(out: StuntPose, kind: StuntKind, p: number, side: -1 | 1): void;
export function stuntWeight(p: number): number; // smoothstep(p,0,0.12) * (1 - smoothstep(p,0.88,1))
```
- Joints interpolate with smoothstep between keys; `flip` interpolates linearly. Unlisted joints are 0. A joint absent from one key uses 0 there.
- Tables are for side = +1. For −1: swap left and right joints, negate every joint y and z, and negate flip yaw and roll.
- Signs in this rig: thigh + raises the leg forward; knee − bends; arm + raises forward; spine − leans forward; flip pitch − tips forward; right-arm z + moves outward.

**C-09 Keyframes** (radians; a single number is x; T = thigh, K = knee, A = arm, F = forearm, L/R sides)
- **Tuck** (shared): spine −0.8, chest −0.4, head −0.6, TL/TR 2.1, KL/KR −2.3, AL [1.3,0,0.1], AR [1.3,0,−0.1], FL/FR 1.8.
- **sideRoll**
  - 0: all 0. 
  - 0.15: flip [−0.5,−1.2,0]; spine −0.5, chest −0.3, head −0.4, TL 1.1, TR 0.8, KL −1.4, KR −1.2, AL/AR 1.2, FL/FR 0.8.
  - 0.35: flip [−2.4,−1.57,0]; Tuck. 
  - 0.65: flip [−4.9,−1.57,0]; Tuck.
  - 0.85: flip [−6.0,−0.8,0]; spine −0.4, TL 1.3, TR 0.5, KL −1.7, KR −1.1, AL/AR 0.5, FL/FR 0.9.
  - 1: flip [−2π,0,0]; joints 0.
- **landingRoll:** the sideRoll keys with every flip yaw set to 0.
- **slide**
  - 0: all 0.
  - 0.15 and 0.8: flip [0.95,0,0]; spine −0.3, head −0.3, TR 0.5, KR −0.1, TL 1.1, KL −2.0, AR [−0.6,0,0.7], AL [0.8,0,−0.4], FL/FR 0.5.
  - 0.9: flip [0.3,0,0]; spine −0.4, TR 0.9, KR −1.3, TL 0.6, KL −1.4, AL/AR 0.4, FL/FR 0.7.
  - 1: all 0.
- **wallFlip** (turns to face the wall, then flips backward away from it)
  - 0: all 0.
  - 0.15: flip [0.6,−1.57,0]; spine 0.2, TL 0.3, KL −0.3, TR 0.9, KR −1.4, AL/AR 2.6, FL/FR 0.2.
  - 0.35: flip [2.2,−1.57,0]; Tuck. 
  - 0.65: flip [4.6,−1.57,0]; Tuck.
  - 0.85: flip [5.9,−1.57,0]; TL/TR 0.7, KL/KR −0.7, AL [0.9,0,−0.5], AR [0.9,0,0.5], FL/FR 0.4.
  - 1: flip [2π,0,0]; joints 0.
- **aerialTwist**
  - 0: all 0.
  - 0.2: flip [−0.5,−0.8,0]; TL 0.2, KL −0.3, TR 0.5, KR −0.8, AL [0.6,0,0.1], AR [0.6,0,−0.1], FL/FR 1.9.
  - 0.5: flip [−0.9,−3.6,0]; same joints.
  - 0.8: flip [−0.4,−5.6,0]; TL 0.4, KL −0.5, TR 0.2, KR −0.4, AL [0.2,0,−1.2], AR [0.2,0,1.2], FL/FR 0.2.
  - 1: flip [0,−2π,0]; joints 0.
- **sweep**
  - 0: all 0.
  - 0.2: flip [0,−0.6,0]; spine −0.5, head 0.3, TL 1.9, KL −2.3, TR [0.3,0,1.2], KR 0, AL [0.9,0,−0.3], AR [0.6,0,0.9], FL/FR 0.4.
  - 0.35: flip [0,−1.6,0]; same joints. 
  - 0.7: flip [0,−5.4,0]; same joints.
  - 0.85: flip [0,−6.1,0]; spine −0.3, TL 1.0, KL −1.3, TR [0.4,0,0.4], KR −0.6, AL/AR 0.3, FL/FR 0.5.
  - 1: flip [0,−2π,0]; joints 0.

**C-10 Hero look, Vesper Kade** (1.78 m; no external design reference, so this text is the visual spec)
- Palette: skin `0xb9825f`, coat `0x9a3b24`, trouser `0x4a5560`, shirt `0xd8cfc0`, accent `0x2f7f86`, leather `0x5a3d2b`, hair `0xb8bcc0`.
- `buildProceduralHumanoidMesh` gains `outfit?: 'standard' | 'courier'`, default `'standard'`. Courier is built with `hasCoatTails: false`, `hasSunglasses: false`, and changes only:
  - **Chest:** skip the shirt-front and tie boxes. Add curved shells with `new LatheGeometry(points, 12, phiStart, phiLength)`; in Three's lathe, phi π is the front (−z) and π/2 is the right (+x).
    - Coat flap: points `[0.1353,−0.02] [0.147,0.024] [0.1706,0.079] [0.1943,0.145] [0.1845,0.2]`, phi 0.55π to 1.12π. It crosses the centre line, which makes the front asymmetric.
    - Accent piping: the same points with every radius +0.004, phi 1.10π to 1.14π.
    - Coat hem, longer on the right: points `[0.178,−0.16] [0.16,−0.02]`, phi 0.35π to 1.0π.
  - **Neck:** replace the shirt ring with a coat collar `CylinderGeometry(0.066, 0.07, 0.05, 12)` at y 0.02, plus `box(0.07, 0.06, 0.018, 0.045, 0.045, -0.045, -0.2)` (raised right side).
  - **Forearms:** replace the cuff with four shirt rings `CylinderGeometry(0.046, 0.046, 0.022, 8)` at y −0.10, −0.145, −0.19, −0.235.
  - **Hair:** replace `hairSculpt()` with `ellipsoid` calls (radii; centre): `(0.084,0.05,0.095; 0,0.165,0.005)`, `(0.05,0.035,0.07; 0.035,0.19,−0.02)`, `(0.03,0.028,0.045; 0.06,0.165,−0.06)`.
  - **Right thigh only:** leather strap `CylinderGeometry(0.092, 0.09, 0.03, 10)` at x 0.02, y −0.2.
- Deliberately absent: long coat, sunglasses, tie, logos, text.

**C-11 `src/combat.ts`**
```ts
// CombatStepContext gains:
strikesSuspended?: boolean;
// new, beside sweepMeleeHit:
export function sweepRadialHits(o: { playerPos: Vector3; yaw: number; targets: readonly MeleeTarget[] }): HitEvent[];
```
- While suspended: presses still enter `bufferedAttack`, newest wins, and the buffer does not expire. No attack or guard starts. An active guard is released. A recovery already running finishes. Health, cooldown and combo timers run as usual. `guardLatch` still follows the real input, so a held guard resumes as a plain guard, not a parry.
- When suspension ends, the buffered strike starts through the existing `idle` branch.
- `sweepRadialHits` returns one `HitEvent` per target with planar surface distance ≤ `STUNT.sweepRadius` and foot height within `STUNT.sweepFootReach`: `attack: 'kick'`, `comboStep: 0`, `damage: COMBAT.kickDamage`, `counter: false`, `knockback` = planar outward unit vector (facing if the centres coincide) × `COMBAT.punchKnockback`, `hitPos` = target position + `STUNT.sweepHitLift` up.

# Part B — Do

## How to execute (read first)

- **Read:** §1, this part, and every `C-` and `D-` item the current step cites. Load the `implement-change` skill and follow it.
- **One step per session**, in the written order. Do only that step. Finish with its Check, show the command and its output, then stop.
- **Before editing:** confirm the step's prerequisites are in the code, and that each ✓ anchor it uses still matches once. An earlier step may have added lines around an anchor; that is expected.
- **Style:** strict TypeScript, Biome formatting, no `any`, no non-null `!` in source files, no suppressions. Format touched files with `pnpm exec biome check --write <files>`. Add no comments that restate this plan.
- **Pseudocode** in `text` blocks fixes the order and the branches. Names inside it are the contract names; write it as plain, readable code.
- **Tests:** add cases to the named file, using its existing helpers. Never edit or remove an existing case.
- **Manual checks belong to the engineer:** S-10, S-11, S-12b, S-13 and the FPS run in S-16. List what to look at and wait; do not report them as passed.
- **Gates** S-03c, S-07, S-11 and S-16 run `review-change` in a new session that did not write the code.
- **Git:** commit only when the engineer asks.
- **Stuck:** follow §8. Report the step ID, what differed and the evidence. Do not improvise a rule or a value.

Prompt for each session: "Execute step S-XX of `docs/plans/2026-12-22-original-stunt-hero.md`. Follow 'How to execute' first. Stop after the step's Check."

## 5. Preflight

- Baseline, before S-01 only: `git diff --quiet 60e2634 -- src index.html package.json README.md docs/specs docs/adr` exits 0.
- Anchors: for each ✓ below, `git grep --no-index -F -c -e '<anchor>' -- <path>` prints `<path>:1`. All ✓ anchors were counted on 2026-12-22. Leading spaces matter.
- Commands exist in `package.json`: `check`, `build`, `test:e2e`, `dev`. `vitest` is a dev dependency.
- `node_modules/three/package.json` is 0.186.1.
- Run `pnpm check`, then `pnpm build && pnpm test:e2e`, once. Record anything already failing.

**Test seams**
- `src/stunts.ts` functions (new): catch wrong timing and distances; miss world interaction.
- `updatePlayer` (existing): catches selection, walls, ledges, landing and chaining; misses combat.
- `updateCombat` (existing): catches buffering, suspension and guard; misses when stunts start.
- `stepSimulation` (existing): catches strike, stunt, lunge and Agent ordering; misses rendering.
- `updateProjectiles` (existing): catches bullet height; misses Agent aim.
- `strike-lunge.ts` functions (new): catch lunge numbers; miss hit-stop.
- `createHumanoidActor` (existing): catches rotation and ground contact on the real mesh; misses whether motion looks good.
- `createInput` (existing): catches key handling; misses browser events.

## 6. Steps

All commands run from the repository root.

### Milestone A — movement and rules

**S-01 · C-01, C-02, C-04, C-05** — config and pure stunt module.
- Prerequisites: preflight.
- Files: `src/config.ts` (edit; insert C-02 before ✓ `export const FLIGHT = {`, and add `PLAYER.bodyHeight`); `src/stunts.ts`, `src/stunts.test.ts` (new).
- Preserve: every existing config value.
- Check: `pnpm vitest run src/stunts.test.ts`. Speed integrated at 1/120: side roll 3.6 ± 0.1 m, slide from 16 is 8.05 ± 0.15 m. Slide hit height is 0.8 at p 0.5, and 1.85 at p 0.05 and when null. Mutating a source after `copyStuntState` leaves the copy unchanged. `endStunt` returns the old `queued`.

**S-02 · R-01, D-12** — input.
- Prerequisites: none.
- File: `src/player.ts` (edit): after ✓ `  descend: boolean;` add `stunt?: boolean;`.
- File: `src/input.ts` (edit): after ✓ `  let doubleTapQueued = false;` add `let stuntQueued = false;`. Before ✓ `    if (e.code === 'KeyF') {` add a `KeyC` branch that sets it and returns. After ✓ `      descend: held.has('KeyC'),` add `stunt: stuntQueued,`. Set it false in `consumeIntent` beside `jumpQueued = false;` and in `resetHeld`.
- Preserve: `descend` stays true while `KeyC` is held.
- Check: `pnpm vitest run src/input.test.ts`, with new cases: one press gives `stunt` true once, then false; a repeat gives false; `resetHeld` clears it.

**S-03a** — structure only, no behavior change.
- Prerequisites: none.
- File: `src/player.ts` (edit): move the final `boomArmed` reset, at ✓ `  if (s.vel.length() < FLIGHT.boomSpeed * FLIGHT.boomRearmRatio) {`, into a private `rearmBoom(s)` and call it in the same place.
- Preserve: all behavior.
- Check: `pnpm vitest run src/player.test.ts` passes with no test edits.

**S-03b · R-01, R-02, R-03, C-03, C-04** — player integration.
- Prerequisites: S-01, S-02, S-03a.
- File: `src/player.ts` (edit).
- State: after ✓ `  fov: number;` add `stunt: StuntState;`; after ✓ `    fov: CAMERA.fov,` add `stunt: createStuntState(),`; after ✓ `  dst.fov = src.fov;` add `copyStuntState(dst.stunt, src.stunt);`.
- Flight entry: after ✓ `      s.mode = 'flying';` call `endStunt`, clear `twistUsed` and `landingArmed`.
- Wall-run entry: after ✓ `  s.mode = 'wallrun';` clear the same two flags.
- After ✓ `  const planar = computePlanarMove(s.yaw, move, i.sprint);` add:
```text
if stunt.kind is not null:
  if i.stunt and progress >= chainFrom: queued = true
  if isGroundStunt(kind) and jump and progress >= jumpCancelFrom:
    endStunt                      // then continue to the existing switch, which jumps
  else:
    if isGroundStunt(kind): stepGroundStunt else: stepAirStunt
    rearmBoom; return
else if i.stunt and tryStartStunt(...):
  step it once with the matching function; rearmBoom; return
```
- `tryStartStunt` (new, private) takes a `fromQueue: boolean`, applies C-03 and returns true only when a stunt started. Arming a landing returns false, so the normal air step still runs. The three queued calls below pass true; the direct press passes false.
- `stepGroundStunt` (new, private):
```text
time += dt
vel.x, vel.z = dir * stuntSpeed; vel.y = 0; move pos.x, pos.z by vel * dt
ground = groundHeightAt(w, x, z, pos.y, prevFootY)
roll = damp(roll, 0, PLAYER.rollEase, dt)
if pos.y > ground + 0.05:
  mode = 'air'; wasQueued = endStunt; resolveCollisions
  if wasQueued: tryStartStunt     // C-03 rule 4 gives a twist
  return
pos.y = ground; resolveCollisions
if time >= duration: wasQueued = endStunt; if wasQueued: tryStartStunt
```
- `stepAirStunt` (new, private):
```text
time += dt
integrateAir(..., hasMoveInput = kind is 'aerialTwist' and planar.hasInput)
if mode is 'ground': return       // completeLanding already handled the stunt
if time >= duration: wasQueued = endStunt; if wasQueued: tryStartStunt
```
- Landing: at the end of ✓ `function completeLanding(`, in this order: `roll = landingArmed || (kind is an air stunt && queued)`; `endStunt`; clear `twistUsed` and `landingArmed`; if `roll && !blocked`, start `landingRoll` per C-03.
- A stunt started by a chain or a landing is first stepped on the next `updatePlayer` call.
- Preserve: air stunts never call `tryEnterWallRun`; with `stunt` absent, every path behaves as today.
- Check: `pnpm vitest run src/player.test.ts`; all existing cases unchanged, plus:
  - each C-03 rule gives its stunt; flying and `blocked` give none;
  - side roll right at yaw 0 ends at x = 3.6 ± 0.1;
  - a slide toward a wall 2 m ahead ends at least `PLAYER.radius − 1e-3` from it;
  - a slide off a 10 m roof ends in `air` with horizontal speed above 6; with a press queued it becomes `aerialTwist`;
  - W + sprint, press at slide p 0.7 → next kind is `slide`; W without sprint → `sweep`; press at p 0.3 → null;
  - twist started 0.5 s into a jump, and another started 0.05 s in, each pressed again at p 0.7 → `landingRoll` on touchdown (step at `LOOP.fixedDt`; at 1/60 the first lands before p 0.7);
  - armed landing with `blocked` true → `kind` null and `landingArmed` false;
  - wall-run past the wall's end with C on that step → `wallFlip` with a finite unit direction;
  - a second twist in one jump is ignored;
  - jump at p 0.3 is ignored; at p 0.7 gives `vel.y > 0` and `kind` null;
  - double-tap Space mid-slide enters flight with `kind` null.

**S-03c** — first review slice.
- Prerequisites: S-01 to S-03b.
- Check: `pnpm check` passes, then `review-change` on the diff so far.

**S-04 · R-06, C-05** — bullet height.
- Prerequisites: S-01.
- File: `src/projectiles.ts` (edit): after ✓ `  playerForward: Vector3;` in `ProjectileUpdateOptions` add `playerHeight?: number;`. After ✓ `  radius: number,` add `height: number,`. Replace ✓ `cy <= playerPos.y + PLAYER.eyeHeight + 0.15` with `cy <= playerPos.y + height`. After ✓ `      PROJECTILE.hitRadius,` add `opts.playerHeight ?? PLAYER.bodyHeight,`.
- Preserve: behavior when `playerHeight` is absent.
- Check: `pnpm vitest run src/projectiles.test.ts`, with new cases: a bullet at y 1.3 hits with no height and misses with 0.8; a bullet at y 0.5 hits with 0.8.

**S-05 · R-07, C-06** — lunge module.
- Prerequisites: none.
- Files: `src/strike-lunge.ts`, `src/strike-lunge.test.ts` (new).
- Preserve: nothing existing is touched.
- Check: `pnpm vitest run src/strike-lunge.test.ts`. Radius 0.42: target centre 1.9 m ahead, jab → 0.35; 0.7 m → 0; none → 0.175; 1.9 m behind → 0.175. A wall 0.2 m beyond the player radius leaves the hero outside the box. Steps sum to the planned distance.

**S-06a · R-04, C-11, D-14** — combat suspension.
- Prerequisites: none.
- File: `src/combat.ts` (edit). After ✓ `  onHit?: (hit: HitEvent) => void;` add the C-11 field. In `updateCombat`:
```text
suspended = context?.strikesSuspended ?? false
at `if (s.bufferTimer > 0) {`: count down only when not suspended
after the existing bufferCombatInput call: if suspended and bufferedAttack: bufferTimer = COMBAT.bufferWindowSec
after `s.guardLatch = input.guard;`: if suspended and action is 'guard':
    guarding = false; parryTimer = 0; action = 'idle'
fresh guard press, the 'guard' branch and the 'idle' branch: run only when not suspended
end of recovery: start the buffered attack or guard only when not suspended
```
- Anchors: ✓ `  if (s.bufferTimer > 0) {`, ✓ `  const freshGuardPress = input.guard && !s.guardLatch;`, ✓ `  s.guardLatch = input.guard;`, ✓ `  if (s.action === 'idle') {`, ✓ `        if (s.bufferedAttack) {`, ✓ `        } else if (input.guard) {`.
- Preserve: with the field absent, every path is unchanged.
- Check: `pnpm vitest run src/combat.test.ts`, with new cases: punch pressed while suspended for 0.5 s keeps `phase` `none`, then `windup` on the first step after; suspension during recovery lets it finish and starts nothing; guard held across suspension gives `guarding` true and `parryTimer` 0; health still regenerates.

**S-06b · R-04, R-05, R-06, C-11, D-09** — stunts in the simulation.
- Prerequisites: S-03b, S-04, S-06a.
- File: `src/combat.ts` (edit): add `sweepRadialHits` before ✓ `function phaseDurationFor(`.
- File: `src/simulation.ts` (edit).
- After ✓ `  sim.lastMove = intent.move;`: `player.stunt.blocked = combat.phase === 'windup' || combat.phase === 'active'`.
- In the context object at ✓ `    updateCombat(combat, combatInput, playerDt, {` add `strikesSuspended: player.stunt.kind !== null,`.
- Before ✓ `    if (combat.phase === 'windup' && sim.prevNeoPhase !== 'windup') {`: when `kind` is `sweep`, `sweepHitDone` is false and progress ≥ `STUNT.sweepHitAt`, set `sweepHitDone`, then for each `sweepRadialHits` result call `applyHitToAgent` and `sinks.onPlayerHitLanded`.
- After ✓ `    playerForward: sim.playerForward,` add `playerHeight: stuntHitHeight(player.stunt),`.
- `resetSimulation` needs no new line: `copyPlayerState` and `createCombatState` already clear this state.
- Preserve: parry timing outside stunts.
- Check: `pnpm vitest run src/simulation.test.ts src/combat.test.ts`. Use a local helper that calls `tickHitStop(sim.combat, DT)` while `hitStopTimer > 0` and otherwise steps. **Fixtures:** after `placeAgent`, set `state = 'staggered'`, `stateTimer = 99` and `dodgeCooldown = 99`; otherwise the Agent walks into range or dodges. Cases:
  - punch pressed mid-roll: phase stays `none` until the roll ends, then `windup`;
  - C during windup, and an armed landing during windup: `kind` stays null;
  - sweep with two Agents, centres 1.5 m ahead and behind: one hit each; centre 3.0 m away: none;
  - a bullet at 1.3 m crossing the hero mid-slide leaves `resolved` empty, and standing gives one entry;
  - reset clears stunt and buffered strike.

**S-06c · R-07** — lunge in the simulation.
- Prerequisites: S-05, S-06b.
- File: `src/simulation.ts` (edit). After ✓ `  neoAttackSerial: number;` add `lunge: StrikeLunge;`; after ✓ `    neoAttackSerial: 0,` add `lunge: createStrikeLunge(),`; after ✓ `  sim.neoAttackSerial = 0;` cancel it.
- Before ✓ `    sim.prevNeoPhase = combat.phase;`: on `windup → active` in mode `ground` → plan. Then, if mode is not `ground` or phase is not `active` → cancel; otherwise step with `playerDt`. A stunt cannot overlap, because `blocked` covers both phases.
- Preserve: hits register inside `updateCombat`, before the lunge moves the hero.
- Check: `pnpm vitest run src/simulation.test.ts`, same helper and fixtures: jab with the Agent centre 1.9 m ahead registers a hit and moves 0.35 ± 0.02 m; jumping mid-snap stops the lunge; reset clears it.

**S-07** — milestone gate.
- Prerequisites: S-04 to S-06c.
- Check: `pnpm check` passes, then `review-change` on the diff since S-03c.

### Milestone B — how it looks

**S-08 · C-07, C-08, C-09** — poses.
- Prerequisites: S-01.
- Files: `src/characters/pose.ts` (edit; after ✓ `  staggered?: boolean;` add the C-07 field); `src/characters/stunt-poses.ts`, `src/characters/stunt-poses.test.ts` (new).
- Preserve: `Pose` and `JOINT_KEYS`.
- Check: `pnpm vitest run src/characters/stunt-poses.test.ts`. Each stunt at 101 samples stays within thigh −0.7 to 2.3, knee −2.5 to 0, forearm 0 to 2.4, spine and chest −0.9 to 0.6. Flip at p 1 is a multiple of 2π on each axis. Side −1 mirrors side +1. No flip axis moves more than 0.35 rad per 0.01 of progress.

**S-09 · R-08, D-10, D-11** — rig.
- Prerequisites: S-08.
- File: `src/characters/human-rig.ts` (edit). Keep `model = joints?.root ?? cloned.root` and `modelBase`, its starting quaternion. After ✓ `    hitStopVibe: 0,` add rig fields `stuntPose` (`createStuntPose()`), `stuntFade: 0`, `flip: [0,0,0]`, `groundWeight: 0`, `prevKind: null`, `prevTime: 0`, `carryPose` (`createStuntPose()`), `carryWeight: 0`, `flipCarry: [0,0,0]`.
- After the `solvePose(...)` call:
```text
if input.stunt has a kind:
  if kind differs from prevKind or time < prevTime:        // a new stunt began
    copy stuntPose joints into carryPose; carryWeight = stuntFade
    flipCarry = wrapPi of each flip axis
  carryWeight = max(0, carryWeight - safeDt / STUNT.poseFadeSec)
  each flipCarry axis: damp to 0 with STUNT.poseCarryEase
  p = stuntProgress; sampleStuntPose into stuntPose
  blendTo every stuntPose joint toward carryPose by carryWeight
  flip = sampled flip + flipCarry
  w = max(stuntWeight(p), carryWeight); stuntFade = w
  if isGroundStunt(kind): groundWeight = w
  else: groundWeight = max(0, groundWeight - safeDt / STUNT.poseFadeSec)
  prevKind = kind; prevTime = time
else:
  prevKind = null
  stuntFade = max(0, stuntFade - safeDt / STUNT.poseFadeSec); w = stuntFade
  groundWeight = max(0, groundWeight - safeDt / STUNT.poseFadeSec)
  each flip axis: wrapPi, damp to 0 with STUNT.poseCarryEase, snap to 0 below 1e-3
if w > 0:
  blendTo every joint in JOINT_KEYS toward stuntPose by w
  pose.hipsOffset and pose.bodyYaw *= 1 - w
```
- At ✓ `      const lambda = poseLambda(combat, !!input.bulletTimeActive);` use 30 instead while a stunt is active.
- Model transform, after the block that calls `writeProceduralJoints`, only when `w > 0`, `groundWeight > 0` or any `flip` axis is non-zero:
```text
q = quaternion of Euler(flip[0], flip[1], flip[2], 'YXZ'); c = (0, rig.hipsHeight, 0)
model.quaternion = q * modelBase; model.position = c - q applied to c
if groundWeight > 0:
  if joints: root.updateWorldMatrix(true, true)
             lowest = box.setFromObject(model, true).min.y - root world y
             model.position.y -= lowest * groundWeight
  else if a ground stunt is active: model.position.y -= 0.5 * sin(pi * p) * groundWeight
```
- When all three become zero, restore `modelBase` and position (0,0,0) once. `reset()` does the same and clears every field added here. Reuse one module-level `Box3`, `Quaternion`, `Euler` and `Vector3`.
- File: `src/characters/neo-view.ts` (edit): in ✓ `      actor.update(dt, { ...pose, pos: ZERO, applyRootYaw: false });` also pass `stunt: dying > 0 ? undefined : pose.stunt`, so the stunt pose fades out instead of fighting the death tilt.
- Preserve: with no `stunt`, the model transform is never written, so Agents and civilians cost nothing extra.
- Check: `pnpm vitest run src/characters/characters.test.ts`; existing cases unchanged, plus, stepping at 1/60:
  - each ground stunt, p 0.12 to 0.88: lowest vertex of all meshes, read directly from geometry in the test, is within ±0.03 of the root;
  - `wallFlip`: hips stay within 1 cm of standing height;
  - a twist cut at p 0.5: model upright (rotation below 0.02 rad) within 0.5 s;
  - a twist cut at p 0.72 into `landingRoll`: the model never turns more than 0.5 rad in one frame;
  - a slide cut at p 0.7 into `aerialTwist`: hip height moves at most 0.4 m in one frame and settles within 0.15 s;
  - an actor never given a stunt keeps an identity rotation and zero position.

**S-10 · R-10** — main wiring and camera.
- Prerequisites: S-03b, S-09.
- File: `src/main.ts` (edit): before ✓ `      vel: state.vel,` add `stunt: state.stunt,`. On the line containing ✓ `PLAYER.eyeHeight + bob - DEATH.eyeDrop * dying` also subtract `eyeDrop * (1 - dying) * MathUtils.lerp(1, 0.35, cameraRig.blend)`. Declare `let eyeDrop = 0;` after ✓ `  let hitFlashSec = 0;`; reset it after ✓ `    hitFlashSec = 0;`. Move the four consecutive lines `frozen`, `lifeScale`, `worldDt` and `rigDt` (ending at ✓ `    const rigDt = `) above ✓ `    eyePos.set(`, then set `eyeDrop = MathUtils.damp(eyeDrop, stuntEyeDrop(state.stunt), STUNT.eyeDropEase, rigDt)`.
- Preserve: `src/camera.ts` does not change.
- Check: `pnpm check`, then `pnpm dev` and run all six stunts in both views, plus, in first person: dying mid-slide, jump-cancelling a slide, and sliding off a roof. Expect no camera roll, no sudden height jump, and never a view from below the street. (Lowest eye: 1.7 − 0.9 = 0.8 m alive; 1.7 − 1.3 = 0.4 m dead.)

**S-11 · R-08** — motion review, with a person watching.
- Prerequisites: S-10.
- Judge weight, snap and readability of each stunt, and look for Neo's coat stretching or clipping in fast flips.
- Allowed edits: numbers in C-09 only. A coat defect is recorded and planned separately, not patched here.
- Check: you approve the motion; the S-08 and S-09 commands still pass; then `review-change` on Milestone B.

### Milestone C — hero, docs, licence

**S-12a** — structure only, no behavior change.
- Prerequisites: S-09.
- File: `src/characters/human-rig.ts` (edit): after ✓ `  hasSunglasses?: boolean;` add `strikeTrail?: boolean;` (default `hasCoatTails`). Move trail creation at ✓ `      trail = createStrikeTrail();` out of the coat block, under that flag.
- Preserve: every existing actor has a trail exactly when it had one before.
- Check: `pnpm vitest run src/characters/characters.test.ts` passes with no test edits.

**S-12b · C-10** — materials and mesh.
- Prerequisites: S-12a.
- File: `src/characters/materials.ts` (edit): add `KADE_PALETTE` before ✓ `const AGENT_PALETTE: Palette = {`; `kade: HumanoidMaterialSet;` after ✓ `  neo: HumanoidMaterialSet;`; create the set after ✓ `  applyNeoMaterialOverrides(neo);`; add `kade` at ✓ `neo, agent, ...civilianPresets` and ✓ `  return { neo, agent, civilianPresets, setEnvironment };`.
- File: `src/characters/human-mesh.ts` (edit): after ✓ `  hasSunglasses: boolean;` add the `outfit` option, then branch at these places:
  - chest: ✓ `  addMerged(chest, m.shirt, [box(0.07, 0.2, 0.012, 0, 0.08, -0.117)]);` and ✓ `  addMerged(chest, m.accent, [box(0.03, 0.2, 0.008, 0, 0.04, -0.123)]);`
  - neck: ✓ `      new CylinderGeometry(0.058, 0.062, 0.03, 12).translate(0, 0.005, 0),`
  - hair: ✓ `  addMerged(head, m.hair, hairSculpt());`
  - forearm: ✓ `      new CylinderGeometry(0.043, 0.043, 0.02, 8).translate(0, -0.25, 0),`
  - thigh: ✓ `capsule(0.072, 0.22, 0, -0.2, 0)`
- File: `src/characters/human-rig.ts` (edit): add `outfit?: 'standard' | 'courier';` to the options and pass it on after ✓ `      hasSunglasses: options.hasSunglasses ?? false,`.
- Preserve: `'standard'` output has the same mesh and triangle counts as before.
- Check: `pnpm vitest run src/characters/characters.test.ts`, with new cases: Kade is within `TRIANGLE_BUDGET` and `NEO_MESH_BASELINE + MESH_HEADROOM`; Kade has no coat cloth. Then compare four angles, day and night, against C-10: flap, piping, longer right hem, raised collar, wraps, strap and hair are all visible.

**S-13 · R-09, D-13** — hero switch.
- Prerequisites: S-10, S-12b.
- File: `src/characters/neo-view.ts` (edit): `createNeoView` gains a fourth parameter `appearance: { hasCoatTails: boolean; hasSunglasses: boolean; outfit?: 'standard' | 'courier'; strikeTrail?: boolean } = { hasCoatTails: true, hasSunglasses: true }`. Replace ✓ `  const options = { materials, hasCoatTails: true, hasSunglasses: true };` with `const options = { materials, ...appearance };`.
- File: `src/input.ts` (edit): after ✓ `  onToggleGuns?: () => void;` add `onToggleHero?: () => void;`; before ✓ `    if (e.code === 'KeyB') {` add a matching `KeyK` branch.
- File: `src/rig.ts` (edit): after ✓ `  update(dt: number, input: RigUpdateInput): void;` add `setOutfitColors(sleeve: Color, trouser: Color): void;`. Give `legTrouser` its own material, `trouserMat = coatMat.clone()`, because it shares `coatMat` with the sleeves today; the method copies one colour into each.
- File: `src/main.ts` (edit): create `neoView` as today, and `kadeView` with `materialLib.kade` and `{ hasCoatTails: false, hasSunglasses: false, outfit: 'courier', strikeTrail: true }`. Add both carriers; `let heroView = kadeView`; `neoView.carrier.visible = false`.
  - Replace `neoView` with `heroView` in: `getExcluded` (two uses), `isNeoVisible`, the re-enter `reset()`, the per-frame `update(...)`, and the render-mode comparison and `setRenderMode` call after `computeCameraFrame`.
  - Keep `neoView` in `applyLoadedAsset(pack.models.neo, ...)`.
  - Add an `onToggleHero` handler before ✓ `    onToggleGuns: () => {`: hide the old carrier, swap, `reset()`, copy the render mode, show the new one, set the first-person colours.
  - First-person colours: for Kade, `materialLib.kade.coat.color` and `materialLib.kade.trouser.color`; for the existing character, the rig's original `0x0b0f0d` for both. Set Kade's at startup.
- Preserve: `neo.glb` loading and the first-person rig's shapes, and its colours for the existing character.
- Check: `pnpm vitest run src/input.test.ts` covers `KeyK` like `KeyB`. Manual: switch in both views, by day and night, and mid-stunt; exactly one hero and one shadow are visible.

**S-14** — distil into docs (§9).
- Prerequisites: S-11, S-13.
- Files: `index.html` and `README.md` controls (`C` stunt, or descend in flight; `K` switch hero; note that `neo.glb` appears on the second hero); `docs/specs/matrix-sandbox.md`; `docs/adr/0006-stunts-and-original-hero.md` (new; D-04, D-08 to D-11, D-13 to D-16). In the December 17 plan, mark S-18 and S-19 as delivered here.
- Correct these spec statements, which this change makes untrue:
  - behavioral homes: add `stunts.ts`, `strike-lunge.ts` and `stunt-poses.ts` under movement, combat and characters;
  - R-07 and R-11: `C` descends in flight and starts stunts elsewhere; add `K` to the controls;
  - R-12 and Phase 2 D-03: strikes and guard are suspended during stunts;
  - R-14 and R-16: say "the selected hero"; the long coat applies only to the existing character;
  - input rules: add `C` and `K` to the non-repeat list;
  - the `src/player.ts` state machine: stunts, chaining, cancelling and landing rolls.
- Preserve: existing requirement numbers. The spec ends at R-33; the December 17 plan reserves R-34 to R-38 and ADR 0004; Living New York reserves R-39 to R-51 and ADR 0005. Re-check both before writing.
- Check: the spec states everything on the §9 list; `pnpm check` passes.

**S-15 · D-03** — licence.
- Prerequisites: none.
- Files: `LICENSE` (new; standard MIT text, `Copyright (c) 2026 RazvanT`); `package.json` (edit; after ✓ `  "private": true,` add `"license": "MIT",`); one README line saying third-party assets keep their own licences.
- Preserve: `private: true`.
- Check: `pnpm check` passes; `LICENSE` contains the exact copyright line.

**S-16** — final gate.
- Prerequisites: all.
- Check: `pnpm check`, `pnpm build && pnpm test:e2e` pass with output shown; the FPS scenario in §7 is measured; `review-change` has no BLOCKING or IMPORTANT finding. Then delete the plan and run `engineering-handoff`.

## 7. Verification matrix

Format: scenario → expected · where · step. Tests use the real collision grid, combat, Agents and mesh; only DOM events are faked.

- **R-01** C on ground, wall, in air, in flight → the C-03 stunt, or none in flight · `player.test.ts`, `input.test.ts` · S-02, S-03b
- **R-02** slide at a wall 2 m ahead → stops outside it · `player.test.ts` · S-03b
- **R-03** sprint slide, C at p 0.7 → `slide`; late press in an early or late twist → `landingRoll`; ledge press → `aerialTwist` · `player.test.ts` · S-03b
- **R-04** punch mid-roll → strikes after it; armed landing in windup → no roll · `combat.test.ts`, `simulation.test.ts` · S-06a, S-06b
- **R-05** Agents at 1.5 m front and back, and 3.0 m → hit, hit, not hit · `simulation.test.ts` · S-06b
- **R-06** bullet at 1.3 m, height 0.8 or default → miss or hit; same through a real slide · `projectiles.test.ts`, `simulation.test.ts` · S-04, S-06b
- **R-07** jab at 1.9 m, 0.7 m, none → 0.35, 0, 0.175 m · `strike-lunge.test.ts`, `simulation.test.ts` · S-05, S-06c
- **R-08** lowest real vertex, p 0.12 to 0.88 → within ±3 cm; twist cut into a roll → no frame above 0.5 rad · `characters.test.ts` · S-09
- **R-09** `KeyK` → one toggle; one hero visible · `input.test.ts`, manual · S-13
- **R-10** first-person slide, cancel, roof exit and death → eye eases, never below 0.1 m, no roll · manual · S-10
- **Preserved behavior** → every existing test passes unedited · `pnpm check` · every gate
- **FPS** 60 s of chained stunts, third person, night, rain → overlay median ≥ 55 · `pnpm dev` · S-16

## 8. Stop conditions

Stop and return to planning when:
- an anchor does not match exactly once, or a touched file changed in a way no earlier step explains;
- an existing test would need editing, or a strictness rule loosening;
- a stunt needs a rule or value not written here (tuning C-09 in S-11 is allowed);
- a check fails for a reason other than a local slip;
- FPS falls below 55;
- anything would require downloading an asset.

**Who builds what:** Sonnet can take every step except S-11. Use Opus with you watching for S-11 and for judging the look in S-12b.

## 9. Durable doc target

- `docs/specs/matrix-sandbox.md`: R-07 becomes spec R-36, the number already reserved for the lunge. R-01 to R-06 become R-52 to R-57, and R-08 to R-10 become R-58 to R-60. Also keep the C-03 order, C-04 and C-05 values, the C-11 suspension rule, "`player.ts` alone chooses and moves stunts", and the hero's name and look.
- `docs/adr/0006-stunts-and-original-hero.md`: the decisions listed in S-14 with their rejected alternatives.
- Neither keeps steps, anchors or code.

## 10. Review record

Rev 3 review (independent, fresh context), all addressed here:
- Blocking: sweep fixture let the Agent walk into range → S-06b fixtures.
- Important: landing roll during a strike → D-09; lost queued presses → D-06, S-03b; slide could not chain → D-05; first-person death under the street → S-10; circular ground check → D-11, S-09; wall-flip with no wall → C-03 rule 2.
- Minor: free parry → S-06a; buried jacket details → C-10; ledge order → S-03b; requirement numbers → §9; `neo.glb` visibility → D-13; missing step fields → §6, §7.

Rev 4 review (two independent reviewers, fresh context), all addressed here:
- Spec, important: press lost after an early twist → C-03 rule 5; eye height jump on interruption → S-10; body snap between stunts → D-15, S-09.
- Standards, important: ADR and requirement numbers clash → header, S-14, §9; combat state patched from outside → D-14, S-06a; sweep logic in the wrong module → C-11; home named wrongly → §2; stale spec statements → S-14; oversized and mixed steps → S-03a to S-03c, S-06a to S-06c, S-12a.
- Optional, taken: missing anchors, one named body height, one appearance vocabulary, separate trouser colour, bullet wiring test, death wording.
- Accepted as is: during the short death fade, ground contact is measured on a tilting body. The effect is small and lasts under half a second.

Rev 5 closing check (same two reviewers):
- Standards: READY, three optional points, all taken (S-04, S-10, S-14).
- Spec: one important gap, the body jumping about 0.6 m when a slide becomes a twist → `groundWeight` in S-09, written as the reviewer specified. The reviewer saw no other obstacle to READY. Rev 6 itself has not been re-reviewed.
- Unknown until built: motion quality (S-11), coat behavior in fast flips (S-11), FPS (S-16).
