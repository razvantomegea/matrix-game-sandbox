# Living New York: traffic, people, weather and physics

Level: L3 · Status: DRAFT rev 4 (full template), awaiting independent plan review and acceptance · Date: 2026-12-22
Baseline: `main` @ 5097123, clean except for this file
Durable doc: `docs/specs/matrix-sandbox.md` + new `docs/adr/0005-traffic-and-rigid-body-physics.md`

Implementers read Part B, §1 and any ID they are pointed to. Each step names the model it suits: **[S]** Sonnet, **[O]** Opus.

# Part A — Why

## 1. Outcome, scope and risks

The city exists but is mostly static. The player should see cars obeying signals, people crossing, clouds drifting and the sun moving, with cars and people reacting physically when hit.

### Requirements
- **R-01 Clock:** 24 game hours last 720 s of `worldDt`. Start at 00:00. `N` jumps to 12:00 if it is currently night, otherwise to 00:00.
- **R-02 Daylight:** 0 before 05:00, smooth rise to 1 at 07:00, smooth fall from 17:00 to 0 at 19:00. The sun peaks at 38° at 12:00, azimuth 145°.
- **R-03 Clouds:** drifting day clouds from Three's `Sky`; night clouds on their own dome. Rain raises coverage from 0.35 to 0.85.
- **R-04 Traffic:** 40 cars in one-way lanes, following each other and obeying signals. They never enter an intersection on red, or without room to leave it.
- **R-05 Obstacles:** cars brake for the player, Agents, people and wrecks in their lane.
- **R-06 Solid cars:** the player, Agents, people, bullets and camera collide with cars. The player can stand on a roof.
- **R-07 Wrecks:** strong hits turn a car into a rigid body (triggers in C-06). At most 12.
- **R-08 Car hits player:** `IncomingHit` of kind `melee`, damage `min(0.5, 0.03 × speed)`, for cars above 3 m/s, once per second per car. A perfect parry wrecks the car.
- **R-09 Ragdolls:** a person struck by a car above 3 m/s, or within 8 m of a dive-bomb, ragdolls for 5 s, then recycles. At most 6. Agents cannot claim them.
- **R-10 Crossing:** at a corner a walking person crosses straight ahead with probability 0.35, starting only on the walk signal.
- **R-11 Sound:** synthesized traffic hum, horn and crash.
- **R-12 Models:** optional `public/models/cars/{taxi,sedan,suv}.glb`; built-in cars otherwise.
- **R-13 Degraded start:** if Rapier fails to load, log one `console.warn` and play on. Hits then make cars brake and honk.

### Preserve
- Layout for seed 1999, combat, flight, Bullet Time, Code Vision, controls, public function signatures (new parameters are optional) and **every existing test, unedited**.
- Boot state: night, rain, flat fog-matched horizon, `sky.visible === false`.
- NF-02: no external requests, 404s or console errors. NF-03: no `PMREMGenerator` call after startup.
- Pause and hit-stop freeze everything new; Bullet Time slows it.

### Measurable constraint
40 cars, 20 people, 4 Agents, 6 ragdolls and 12 wrecks at 1920×1080 on Iris Xe → 60 s median ≥ 55 FPS, by day and by night. Trade in this order: wrecks, ragdolls, cars.

### Not included
Driving, turning cars, parked cars, traffic police, subways, real map data, interiors, more than 20 people (tried in S-13 only).

### Risks
- Rapier's cost at 120 steps per second is unmeasured. Its docs warn against widely varying timesteps, so S-08 tests Bullet Time scale.
- A lane stays blocked while a wreck sits near the player. This is intended; the box rule keeps cross streets clear.
- Reversible by reverting commits. No saved data and no migration.

## 2. Before → after

**Example: the player kicks a taxi at (2.5, 0, −30).**
- **Before:** there is no taxi. `src/simulation.ts#stepSimulation` passes only `agentTargets(agents)` to `updateCombat`.
- **After:**
  1. `stepSimulation` passes `[...agentTargets(agents), ...carTargets(sim)]`.
  2. `sweepMeleeHit` picks target `car-7` and calls `onHit`.
  3. `applyHitToCar` sees `attack: 'kick'`, marks car 7 `wrecked` and queues an impulse of 9 m/s × 1500 kg.
  4. `stepStreet` runs `physics.step`, which makes the body dynamic, applies the impulse and writes the pose back.
  5. `world.movers` gets the new enclosing box. The renderer draws the new pose and a `crash` event plays sound and sparks.
- **Failure paths:**
  - No physics: the car stops for 3 s and honks.
  - 13th wreck: the oldest wreck is recycled first.
  - Body falls below −2 m or becomes non-finite: body reset, car recycled.

**Open first:** `src/traffic.ts` for what cars do, then `src/street.ts` for how traffic meets the rest of the game.

## 3. Decisions
- **D-01** Extend the procedural city (user, Q1). Real map data would replace layout, collision and spawning.
- **D-02** Add `@dimforge/rapier3d-compat` 0.21.0, pinned (user, Q2). Reverses ADR 0001–0003 deferrals. Player and Agents stay kinematic.
- **D-03** 12-minute day, `N` skips (user, Q3).
- **D-04** No driving (user, Q4).
- **D-05** Models must be CC0, or CC-BY with credit in `docs/CREDITS.md`. No ripped assets: personal use does not lift copyright, and pushing to the GitHub remote distributes them. Models the user obtains stay local and uncommitted.
- **D-06** Night clouds use a separate dome, because `atmosphere.test.ts` requires the `Sky` hidden at night.
- **D-07** People keep procedural bodies. A `civilian.glb` falls as one stiff piece.
- **D-08** All sound stays synthesized, matching R-15 of the spec.
- **D-09** Traffic is opt-in through `trafficCount` (default 0), because existing tests build simulations directly and must not meet cars.
- **D-10** Moving cars join collision as a short list beside the static grid, scanned linearly. Rebuilding the grid 120 times a second would cost more. Tradeoff: a rotated wreck blocks as its enclosing upright box.
- **D-11** Each street is one-way and cars never turn, which removes merging and turning conflicts.

**OPEN QUESTIONS:** None.

## 4. Contracts

### C-01 `src/config.ts` — add before `export const DEATH = {`
```ts
export const CLOCK = {
  daySec: 720, startHour: 0, dawnStart: 5, dawnEnd: 7, duskStart: 17, duskEnd: 19,
  azimuthPerHour: 12.5, minLightElevationDeg: 8,
} as const;

export const CLOUDS = {
  dryCoverage: 0.35, wetCoverage: 0.85, dryDensity: 0.4, wetDensity: 0.7,
  nightRadius: 1000, nightOpacity: 0.55,
} as const;

export const TRAFFIC = {
  count: 40, laneOffset: 2.5, maxSpeed: 11, accel: 2, brake: 3, maxBrake: 8,
  headwaySec: 1.2, minGap: 2.5, lookAhead: 40, stopLine: 11.5, boxExit: 11.5,
  greenSec: 18, yellowSec: 3, allRedSec: 2, walkStartSec: 8,
  initialMinDist: 15, spawnMinDist: 120, spawnMaxDist: 170, recycleDist: 185,
  spawnGap: 12, spawnTries: 20, recyclesPerStep: 4,
  stuckSec: 20, stuckMinDist: 60, hornWaitSec: 6, hornCooldownSec: 8,
  hitMinSpeed: 3, hitDamagePerSpeed: 0.03, hitMaxDamage: 0.5, hitCooldownSec: 1,
  punchedBrakeSec: 3,
} as const;

export const PHYSICS = {
  gravity: -9.81, maxWrecks: 12, wreckSettleSec: 12, wreckRecycleDist: 60,
  settleSpeed: 0.2, killY: -2, friction: 0.8, linearDamping: 0.3, angularDamping: 0.5,
  blastRadius: 14, blastSpeed: 16, kickSpeed: 9, finisherSpeed: 7, parrySpeed: 12,
  ramMinSpeed: 25, ramScale: 0.3, ramMaxSpeed: 30, chainMinSpeed: 3, chainShare: 0.5,
  maxRagdolls: 6, ragdollSec: 5, ragdollBlastRadius: 8, ragdollBlastSpeed: 9,
  ragdollCarShare: 0.8, ragdollLift: 2.5, ragdollAngularDamping: 2,
} as const;
```
Also add `crossChance: 0.35` to `CIVILIAN`.

### C-02 `src/traffic.ts` (new, pure; no Rapier, no meshes)
```ts
export type CarState = 'driving' | 'wrecked';
export type StreetAxis = 'x' | 'z';
export type SignalColor = 'green' | 'yellow' | 'red';
export interface CarModel { name: 'taxi' | 'sedan' | 'suv'; length: number; width: number; height: number; mass: number }
export const CAR_MODELS: readonly CarModel[]; // taxi & sedan 4.8×1.9×1.5 m, 1500 kg; suv 4.9×2.0×1.8 m, 2100 kg
export interface Car {
  id: string;            // `car-${index}`
  index: number;
  model: number;         // index % 5: 0,1 → taxi; 2,3 → sedan; 4 → suv
  axis: StreetAxis;      // axis of travel
  line: number;          // street index k; centreline at k * 80
  lane: -1 | 1;
  pos: Vector3;          // centre of the footprint at street level
  quat: Quaternion;      // model forward is local −Z
  speed: number;
  state: CarState;
  serial: number;        // +1 on every placement, so physics can detect a teleport
  brakeSec: number;      // forced braking left
  waitSec: number;       // continuous time below 0.1 m/s
  hornCooldown: number;
  hitCooldown: number;
  wreckSec: number;      // age as a wreck
  settledSec: number;    // continuous time at rest as a wreck
}
export interface Traffic { cars: Car[]; clockSec: number; rng: () => number }
export interface Obstacle { x: number; z: number; radius: number; isPlayer?: boolean }

export function streetDir(line: number): 1 | -1;   // even → 1, odd → −1
export function createTraffic(count: number, seed: number, playerPos: Vector3): Traffic;
export function signalAt(clockSec: number, ix: number, iz: number, axis: StreetAxis): SignalColor;
export function walkAllowed(clockSec: number, ix: number, iz: number, crossedAxis: StreetAxis): boolean;
export function updateTraffic(t: Traffic, obstacles: readonly Obstacle[], playerPos: Vector3, dt: number, onHorn?: (car: Car) => void): void;
export function carTouches(car: Car, x: number, z: number, radius: number): boolean; // driving cars only
export function carBox(car: Car, out: Box): boolean;   // false when the lowest corner is ≥ 0.5 m up
export function wreckCar(t: Traffic, car: Car): void;  // no-op if wrecked; recycles the oldest wreck at the cap
export function recycleCar(t: Traffic, car: Car, playerPos: Vector3): boolean;
export function resetTraffic(t: Traffic, playerPos: Vector3): void;
```
**Signal rule.** `phase = (clockSec + ((ix + iz) & 1) * 23) mod 46`.
- Axis `x`: green in [0, 18), yellow in [18, 21), else red.
- Axis `z`: green in [23, 41), yellow in [41, 44), else red.
- `walkAllowed` for crossing the `x` road: phase in [23, 31). For the `z` road: [0, 8). The slowest walker needs 13.6 s of the 23 s before that road turns green.

**Driving rule**, per driving car, with `s` = position along its direction of travel:
1. `gap` starts at infinity and `leadSpeed` at 0. Every candidate below keeps the smallest gap.
2. Same axis, line and lane, car ahead: gap = bumper to bumper; `leadSpeed` = its speed (0 if wrecked).
3. Obstacle, or a wreck from any street treated as a circle of radius 2.4 m, within `lookAhead`: counts if its sideways distance from the lane centre is below `width/2 + radius + 0.2`. Gap = distance − radius − length/2.
4. Next intersection whose stop line is still ahead of the front bumper: stop at the line if any of these holds.
   - The signal is red.
   - It is yellow and `v² / (2 × distance) ≤ 4`, so the car can stop comfortably.
   - The nearest car or wreck beyond leaves less than `length + minGap` after the far side (`boxExit`).
5. `target = minGap + max(0, v × headway + v × (v − leadSpeed) / (2 × √(accel × brake)))`.
6. `a = accel × (1 − (v / maxSpeed)⁴ − (target / max(gap, 0.1))²)`, clamped to [−maxBrake, accel]. If `brakeSec > 0`, `a = −maxBrake`.
7. `v = max(0, v + a × dt)`, then move by `min(v × dt, max(0, gap − 0.3))`. This hard limit guarantees no overlap and no crossing of a red stop line.
8. A car already past its stop line ignores that signal.

**Horn:** when `waitSec > hornWaitSec`, the closest blocker is the player, and `hornCooldown` is 0.

**Placement:** draw line, lane and position from `t.rng`, up to `spawnTries` times.
- Reject if outside the distance range, off the map (|s| > 830), within 14 m of an intersection centre, or closer than `spawnGap` to a car in that lane.
- Recycling uses 120–170 m; creation and reset use 15–170 m.
- On failure at recycling: return `false`, leave the car, retry next step. On failure at creation or reset: use the first free position found by scanning lines and 12 m slots in order.

**Recycling**, at most `recyclesPerStep` per step:
- Driving: over 185 m away, off the map, or `waitSec > 20` and over 60 m away.
- Wrecked: `settledSec > 12` and over 60 m away, or killed (`settledSec = Infinity`, C-04) at any distance.

### C-03 `src/collision.ts`
`World` gains `movers: Box[]`; `buildWorld` returns `movers: []`. `slabBoxHit` becomes exported.
- `groundHeightAt`: apply the same roof test to movers.
- `resolveCollisions`: resolve **movers first, then static boxes**, so a car can never push someone into a building.
- `raycastWorld`: test every mover with the same padding, after the grid loop.
- `nearestWall`: unchanged, so there is no wall-running on cars.

### C-04 `src/physics.ts` (new; the only Rapier import)
```ts
export type RagdollJoint = 'head' | 'leftArm' | 'leftForeArm' | 'rightArm' | 'rightForeArm'
  | 'leftUpLeg' | 'leftLeg' | 'rightUpLeg' | 'rightLeg';
export interface RagdollPose { hipsPos: Vector3; hipsQuat: Quaternion; joints: Record<RagdollJoint, Quaternion> } // joints are parent-relative
export interface Physics {
  step(cars: readonly Car[], dt: number, onChain: (hit: Car, by: Car) => void): void;
  push(car: Car, deltaV: Vector3, at: Vector3): void;      // impulse = deltaV × mass, applied in the next step
  startRagdoll(id: string, pos: Vector3, yaw: number, height: number, velocity: Vector3): boolean; // false at the cap or if the id is active
  ragdollPose(id: string): RagdollPose | null;             // null if unknown or its body was killed
  endRagdoll(id: string): void;
  reset(): void;
  dispose(): void;
}
export function loadPhysics(): Promise<(world: World) => Physics>;
```
- `loadPhysics` does `const { default: RAPIER } = await import('@dimforge/rapier3d-compat'); await RAPIER.init();`.
- **Static bodies:** ground cuboid 1000 × 0.5 × 1000 half-extents centred at y = −0.5, and one cuboid per `world.boxes` entry. Friction 0.8.
- **Collision groups** (`member << 16 | mask`): static 1, car 2, ragdoll 4. Static hits 2|4; car hits 1|2|4; ragdoll hits 1|2.
- **Car body:** created on first sight, origin at `car.pos`, cuboid collider lifted by half its height, mass from the model, CCD on, collision events on.
  - Driving: `KinematicPositionBased`, moved with `setNextKinematicTranslation` and `setNextKinematicRotation`.
  - `serial` changed: `setTranslation` and `setRotation` instead, zero velocities, drop queued pushes.
  - Driving → wrecked: `setBodyType(Dynamic, true)`, `setLinvel(forward × speed)`, then queued pushes through `applyImpulseAtPoint`.
  - Wrecked → driving: back to `KinematicPositionBased`.
- **Step:** `dt <= 0` returns at once. Otherwise set `timestep = dt`, sync the cars, `step(eventQueue)`, copy each wreck's pose back, and raise `settledSec` while linear and angular speed are both below `settleSpeed` (else reset it to 0).
- **Chain hits:** on a collision-start event between a wreck and a driving car with relative speed above `chainMinSpeed`, call `onChain`.
- **Kill rule:** a wreck that is non-finite or below `killY` gets `settledSec = Infinity`, which makes it recyclable at any distance. A ragdoll in that state returns a `null` pose.
- **Ragdoll:** 10 bodies whose origins sit on the mesh joints of `src/characters/human-mesh.ts#buildProceduralHumanoidMesh`, scaled by `height / 1.78`. Total mass 75 kg. Offsets in metres from the parent joint:
  - torso: origin at hips (0, 0.94, 0); capsule half-height 0.14, radius 0.14, centred 0.22 up; 40 kg
  - head: ball joint at (0, 0.53, 0) on the torso; ball radius 0.11, centred 0.1 up; 5 kg
  - upper arms: ball joint at (±0.2, 0.37, 0) on the torso; capsule 0.1 / 0.05, centred −0.145; 2.5 kg each
  - forearms: hinge at (0, −0.29, 0) on the upper arm, axis +X, limits [0, 2.4]; capsule 0.09 / 0.04, centred −0.13; 1.5 kg each
  - thighs: ball joint at (±0.095, −0.04, 0) on the torso; capsule 0.15 / 0.07, centred −0.22; 7 kg each
  - shins: hinge at (0, −0.44, 0) on the thigh, axis +X, limits [−2.3, 0]; capsule 0.15 / 0.055, centred −0.21; 4 kg each
  - every body starts with `velocity`; joint-connected bodies do not collide with each other (group mask)

### C-05 `src/characters/civilians.ts` and `human-rig.ts`
```ts
export type CivilianBehaviorState = 'walk' | 'look_up' | 'flee' | 'wait' | 'ragdoll' | 'claimed';
export interface StreetSignals { walkAllowed(ix: number, iz: number, crossedAxis: 'x' | 'z'): boolean }
export function updateCivilians(system, world, playerPos, worldDt, signals?: StreetSignals): void;
export function startCivilianRagdoll(system: CivilianSystem, index: number): boolean; // false if claimed or already ragdoll
export function recycleRagdoll(system: CivilianSystem, index: number, world: World, playerPos: Vector3): void;
// crowd renderer: sync(system, worldDt, ragdollPose?: (id: string) => RagdollPose | null)
// HumanoidActor: applyRagdoll(pose: RagdollPose | null): void
```
- Without `signals`, behavior and random draws are exactly as today.
- **Corner rule**, in `walkAgent` on reaching a corner in state `walk` with `signals`:
  1. Heading `h` = travel direction of `perimeterSide` and `perimeterDir` (side 0 is +x, 1 is +z, 2 is −x, 3 is −z; reversed when dir is −1).
  2. Draw once. If it is ≥ `crossChance`, or the block one step along `h` is off the map, call `advanceSide` as today.
  3. Otherwise enter `wait` with zero velocity.
- **Wait rule:** each step ask `walkAllowed(round(x / 80), round(z / 80), axis)`, where `axis` is `z` when heading along x and `x` when heading along z. When true, add `h` to `blockX` or `blockZ`, keep side and dir, and set `walk`. The next target corner lies straight across, so existing walking code does the rest.
- `flee` never waits or starts a crossing. A person already crossing keeps going.
- `ragdoll`: skipped by movement, hazards, claiming and distance recycling. Drawn from the physics pose.
- `applyRagdoll(pose)`: root at `hipsPos` with zero rotation, `body` transform zeroed, hips joint at (0,0,0) with `hipsQuat`, spine, chest and neck at identity, the nine joints from the pose. For a GLB: root quaternion = `hipsQuat`, root position = `hipsPos − hipsQuat · (0, hipsHeight, 0)`.
- `applyRagdoll(null)`: root rotation and every joint rotation to 0; the next `update` restores positions.

### C-06 `src/street.ts` (new; connects traffic, physics and people)
```ts
export type TrafficEvent =
  | { type: 'crash'; pos: Vector3; strength: number }   // strength 0..1 = min(1, deltaV / 16)
  | { type: 'horn'; pos: Vector3 }
  | { type: 'person_hit'; pos: Vector3 };
export interface Street { traffic: Traffic; ragdolls: Map<number, number> } // civilian index → seconds left
export function carTargets(sim: Simulation): MeleeTarget[];
export function applyHitToCar(sim: Simulation, hit: HitEvent, emit: (e: TrafficEvent) => void): boolean; // true if targetId is a car
export function applyImpactToStreet(sim: Simulation, origin: Vector3, strength: number, emit): void;
export function stepStreet(sim: Simulation, dt: number, sinks: SimulationSinks): void;
export function resetStreet(sim: Simulation): void;
```
- **Melee target:** the point on the car's length axis closest to the player, radius 1, the car's height. Driving and wrecked cars both count.
- **What wrecks or pushes a car**, as speed change in m/s, each applied 0.2 m above `car.pos`:
  - kick 9, finisher 7, times 1.5 on a counter; direction = horizontal knockback plus 0.35 up, normalized
  - dive-bomb within 14 m: `16 × strength × (1 − d / 14)`; outward plus 0.6 up, normalized
  - perfect parry: 12, away from the player plus 0.35 up, normalized
  - ram: previous player speed above 25 and the segment `previous.pos → previous.pos + previous.vel × dt` crosses the car's box padded by 0.7: `min(30, 0.3 × speed)` along that velocity
  - chain: 0.5 × relative velocity
- **Punch:** `brakeSec = 3` and a horn. The same applies to every wreck trigger when `sim.physics` is null.
- **`stepStreet` order:**
  1. If there are no cars, skip to rule 7, because a dive-bomb can still start ragdolls.
  2. Obstacles: player (radius 0.4, only below 3 m height), Agents, and people not claimed or ragdolling.
  3. `updateTraffic`, forwarding horns.
  4. Ram test.
  5. Car against player: `carTouches`, player foot below the car's roof − 0.1, car speed above 3, `hitCooldown` 0, alive → `evaluateIncomingHit`, `onIncomingResolved`. `parried` → parry push; `hit` → set `car.speed = 0`.
  6. Car against people: `startRagdoll` with `forward × speed × 0.8` plus 2.5 up. If it returns false or there is no physics, the person flees instead.
  7. `physics.step`; chain hits call `wreckCar` then `push`.
  8. Rebuild `world.movers` from `carBox`.
  9. Count ragdolls down. At 0, or on a `null` pose, call `endRagdoll` and `recycleRagdoll`.
- **Dive-bomb on people** within 8 m: outward 9 × (1 − d / 8), plus 2.5 up.

### C-07 `src/simulation.ts`
- `Simulation` gains `street: Street` and `physics: Physics | null` (assignable after creation).
- `createSimulation(world, seed, options?: { agentCount?: number; trafficCount?: number; physics?: Physics })`. Traffic seed `seed ^ 0x7a1f`.
- `SimulationSinks` gains **optional** `onTrafficEvent?(e: TrafficEvent): void`, so the recorder in `simulation.test.ts` still compiles.

### C-08 `src/atmosphere.ts`
```ts
export function daylightAt(hour: number): number;
export function sunElevationAt(hour: number): number;  // 38 × sin(π × (hour − 6) / 12)
export function stepAtmosphereState(state: AtmosphereState, realDt: number, dayTarget: number = state.targetDay): void;
// Atmosphere gains: readonly hour: number; skyObjects: Object3D[]  (sky and night dome)
```
- `daylightAt(h) = smoothstep(5, 7, h) × (1 − smoothstep(17, 19, h))`.
- `AtmosphereState` keeps exactly its five fields (an existing test compares them). The hour lives in the `createAtmosphere` closure.
- `toggleDayNight`: call `toggleDayNightState`, then set the hour to 12 or 0.
- `update`: advance the hour by `worldDt × 24 / 720` modulo 24, set `targetDay` to 1 when daylight ≥ 0.5, then ease toward `daylightAt(hour)`.

### C-09 Rendering, sound and models
```ts
// src/traffic-render.ts (new)
export interface TrafficRenderer { group: Group; sync(cars: readonly Car[], clockSec: number, dayBlend: number): void; applyModels(models: CarModelPack): void }
export function createTrafficRenderer(): TrafficRenderer;
// src/car-models.ts (new)
export type CarModelPack = Partial<Record<CarModel['name'], Group>>;
export function loadCarModels(entries?: readonly string[], load?: (url: string) => Promise<{ scene: Group }>): Promise<{ models: CarModelPack; errors: { name: string; message: string }[] }>;
// src/audio.ts, SoundEngine gains
setTrafficHum(level: number, paused: boolean): void; playHorn(gain: number): void; playCrash(strength: number, gain: number): void;
// virtual:character-models gains
export const availableCarModels: readonly string[];
```

# Part B — Do

## 5. Baseline and preflight
Run from the repository root. Any failure is a stop condition (§8).
- `git rev-parse --short HEAD` → `5097123` or a descendant that does not touch the files below.
- `pnpm check`, then `pnpm build && pnpm test:e2e` → record results before editing.
- Installed: three 0.186.1, vitest 5.0.3, typescript 7.0.2. Added in S-01: `@dimforge/rapier3d-compat` 0.21.0. Its signatures were read from the published 0.21.0 type files.
- Each anchor must match exactly once: `git grep -F -c -e '<anchor>' -- <path>`. All anchors quoted in §6 matched once at the baseline.
- **Baseline FPS (user at the keyboard):** `pnpm dev`, 1080p, 60 s by day and 60 s by night in rain. If either median is below 55, stop and ask.

## 6. Steps
Every step ends with `pnpm check` green, and existing test files are only added to.

### S-01 [S] · D-02 — Add Rapier and prove it loads
- Prerequisites: preflight.
- Run `pnpm add -E @dimforge/rapier3d-compat@0.21.0`.
- New `src/physics.ts`: only `loadPhysics` and a factory that builds the static bodies, with `step`, `reset` and `dispose`.
- New `src/physics.test.ts`: "loads and steps a world with one building".
- Check: `pnpm vitest run src/physics.test.ts`, then `pnpm build && pnpm test:e2e`.
- If either fails to load Rapier: stop and ask.

### S-02 [S] · C-01 — Configuration
- `src/config.ts`: insert C-01 before `export const DEATH = {`; add `crossChance` as the last `CIVILIAN` key.
- Check: `pnpm check`.

### S-03 [S] · R-01, R-02, C-08 — Clock and sun
- `src/atmosphere.ts` anchors and edits:
  - `export function stepAtmosphereState(state: AtmosphereState, realDt: number): void {` → C-08 signature.
  - `    state.targetDay,` → `    dayTarget,`.
  - `    stepAtmosphereState(state, realDt);` → the `update` rule in C-08.
  - `    toggleDayNight: () => toggleDayNightState(state),` → the toggle rule in C-08.
  - `    MathUtils.degToRad(ATMOSPHERE.sunAzimuthDeg),` → use a new `azimuthDeg` parameter of `sunDirection`, default `ATMOSPHERE.sunAzimuthDeg`.
  - `      MathUtils.lerp(SKY_NIGHT_ELEVATION_DEG, ATMOSPHERE.sunElevationDeg, dayBlend),` → use `sunElevationAt(hour)` as the day end, and azimuth `145 + (hour − 12) × 12.5`.
  - `    lightOffset.lerpVectors(NIGHT_LIGHT_OFFSET, dayLightOffset, dayBlend);` → recompute `dayLightOffset` first, with elevation `max(8, sunElevationAt(hour))`.
- Preserve: `bakeEnvironments` and its fixed noon sun.
- Tests added to `src/atmosphere.test.ts`:
  - `daylightAt`: 0 → 0, 5 → 0, 6 → 0.5, 7 → 1, 12 → 1, 18 → 0.5, 19 → 0.
  - `sunElevationAt`: 12 → 38, 6 → 0.
  - 720 s of `worldDt` returns the hour to its start.
  - `worldDt = 0` leaves the hour unchanged.
  - `toggleDayNight()` at boot sets the hour to 12, and again to 0.
- Check: `pnpm vitest run src/atmosphere.test.ts`.

### S-04 [S] · R-03, D-06 — Clouds
- In `updateLook`, set `cloudCoverage` and `cloudDensity` by lerping C-01 values with `wetness`, and `time` from accumulated `worldDt` seconds. Uniform names verified in `node_modules/three/examples/jsm/objects/Sky.js`.
- Night dome: `SphereGeometry(1000, 32, 16)` with a `ShaderMaterial` (`BackSide`, transparent, `depthWrite: false`, `fog: false`), centred on `focusPos` each update.
  - Fragment: 4-octave value noise on `dir.xz / max(dir.y, 0.05) × 1.5 + time × 0.004`; mask = `smoothstep(1 − coverage, 1 − coverage + 0.3, noise)`.
  - Colour `vec3(0.016, 0.03, 0.022)`; alpha = mask × 0.55 × `smoothstep(0.12, 0.35, dir.y)` × (1 − dayBlend).
  - Hidden when `dayBlend > 0.99`. Expose its uniforms on the material.
- `    scene.remove(hemi, sunLight, sunLight.target, sky, rain);` → also remove and dispose the dome.
- `src/main.ts`: `      ? [atmosphere.sky, neoView.actor.root]` → `? [...atmosphere.skyObjects, neoView.actor.root]`; `      : [atmosphere.sky];` → `: atmosphere.skyObjects;`.
- Tests: coverage is 0.85 wet and 0.35 dry; the dome is visible at night and hidden at noon; `sky.visible` is still false at boot; dispose removes the dome.
- Check: `pnpm vitest run src/atmosphere.test.ts`; then look up at noon and midnight in `pnpm dev`: clouds drift, and the night horizon has no visible seam.

### S-05 [O] · R-04, R-05, C-02 — Traffic logic
- New `src/traffic.ts` per C-02. Reuse `mulberry32` from `src/city-layout.ts` and derive the 80 m pitch from `CITY`.
- New `src/traffic.test.ts`:
  - signals: at every whole second of 0–46, x and z are never both non-red; the offset at (1, 0) is 23 s.
  - walk: whenever `walkAllowed` is true, that road stays red for at least 13.6 s more.
  - 10 minutes at 1/120 s, 40 cars, fixed player at (400, 0, 400): no front bumper crosses a stop line on red, no same-lane bumper gap below 0, and every car has moved at least 100 m or been recycled.
  - an obstacle 20 m ahead of a car at 11 m/s: it stops at least 1 m short.
  - a wreck across the exit lane: following cars wait before the stop line, not in the box.
  - same seed twice → identical positions after 60 s; `dt = 0` changes nothing.
  - a 13th `wreckCar` leaves 12 wrecks and recycles the oldest.
- Check: `pnpm vitest run src/traffic.test.ts`.

### S-06 [S] · R-06, C-03 — Moving boxes
- `src/collision.ts` anchors: `  grid: Map<string, number[]>;` (add the field after), `  return { boxes, cell, grid };`, `function slabBoxHit(`, `  return highest;` (mover loop before), and the first line of the `resolveCollisions` body.
- Extract the per-box closure of `resolveCollisions` into `pushOutOfBox(b, pos, radius)` and call it for movers, then for nearby static boxes. In `raycastWorld`, add the mover loop just before its final `return best;`.
- Tests added to `src/collision.test.ts`, with a mover 4.8 × 1.9 × 1.5 m:
  - ground height is 1.5 on its roof and 0 beside it
  - a position inside is pushed out by the radius
  - a ray at 1 m height hits it, and one at 2 m does not
  - a mover pressed against a tower never leaves the position inside the tower
  - `nearestWall` ignores it
- Check: `pnpm vitest run src/collision.test.ts src/player.test.ts src/camera.test.ts src/projectiles.test.ts`.

### S-07 [O] · R-05, R-08, C-06, C-07 — Connect traffic to the game, without physics
- New `src/street.ts` per C-06. Every wreck trigger takes its no-physics branch for now.
- `src/simulation.ts` anchors and edits:
  - `  options?: { agentCount?: number },` and `    prevNeoPhase: 'none',` → C-07 options and fields.
  - `  onDeath(): void;` → add the optional sink after it.
  - `      applyImpactToAgents(agents, e.pos, e.strength);` → also `applyImpactToStreet`.
  - `      targets: agentTargets(agents),` → append `carTargets(sim)`.
  - `        applyHitToAgent(agents, hit);` → only when `applyHitToCar` returns false.
  - `  updateCivilians(civilians, world, player.pos, worldDt);` → `stepStreet` before it, and pass `signals` when there are cars.
  - `  sim.agents.defeatedCount = 0;` → `resetStreet(sim)` after it.
- New `src/street.test.ts`:
  - default options create no cars and leave `world.movers` empty
  - a car at 10 m/s touching the player deals 0.3 damage once, not again within 1 s
  - a perfect parry deals 0 damage
  - a punch makes the car brake and emits one `horn`
  - an Agent standing beside a car can still be hit
  - `resetSimulation` restores 40 driving cars and clears ragdolls
- Check: `pnpm vitest run src/street.test.ts src/simulation.test.ts`.

### S-08 [O] · R-07, C-04 — Car physics
- Extend `src/physics.ts` with car bodies and `push`; turn on the physics branches in `src/street.ts`.
- Tests added to `src/physics.test.ts` and `src/street.test.ts`:
  - a driving car's body follows its traffic position within 1 cm
  - a kicked car gains 9 m/s ± 10 % and comes to rest within 15 s
  - a strength-1 dive-bomb 5 m away moves a car more than 2 m, and one 15 m away does not move it
  - a car thrown at a building stays outside it
  - 12 wrecks for 60 s: every position finite and above −0.5 m
  - the same kick at world scale 0.15 ends within 20 % of the full-speed distance
  - a wreck hitting a driving car faster than 3 m/s wrecks it
  - recycling returns the body to kinematic with no leftover velocity
- Check: `pnpm vitest run src/physics.test.ts src/street.test.ts`.

### S-09 [S] · R-04, R-12, D-05 — Car visuals
- New `src/traffic-render.ts`:
  - Per model, one `InstancedMesh` per material: paint (per-instance colour), glass, dark trim with wheels, headlights, tail lights. `frustumCulled = false`; set `count` each sync.
  - Built-in shape from boxes: lower body to 0.55 of the height, cabin 0.55 of the length and 0.85 of the width, four 0.32 m radius wheels. The taxi adds a roof sign.
  - Colours: taxi `0xf2b705`; sedans and SUVs cycle `0x15181c`, `0xd9dcdf`, `0x6b1f1f`, `0x23364d`.
  - Headlight emissive intensity 0.2 by day and 3 at night. Tail lights 1, or 3 while braking (car speed lower than last sync).
  - Signals: at each of the 441 intersections, one pole per axis at (±8.5, ±8.5) and one lamp box at 5 m. Lamps form 4 instanced meshes (parity × axis), so a colour change is one material update.
- `src/main.ts`: `  const sim = createSimulation(world, CITY.seed);` → pass `{ trafficCount: TRAFFIC.count }`. Sync the renderer after `    civilianCrowd.sync(sim.civilians, worldDt);`.
- New `src/car-models.ts`: accept only `taxi.glb`, `sedan.glb`, `suv.glb`; scale to the model length, centre it, set it on y = 0. A failed file is reported and the built-in car stays.
- `vite.config.ts` and `src/vite-env.d.ts`: also export `availableCarModels` from `public/models/cars`, or `[]` if absent.
- Find models under D-05, at most 15k triangles each. First candidates: [Kenney Car Kit](https://kenney.nl/assets/car-kit) and [rgsdev's vehicle pack](https://rgsdev.itch.io/free-low-poly-vehicles-pack), both listed as CC0. Read the licence on the page, record it in `docs/CREDITS.md`, and convert to GLB if needed. If nothing suits, keep the built-in cars.
- Tests: new `src/traffic-render.test.ts` (instance counts total 40; a wreck's rotation reaches its matrix; lamps match `signalAt`) and `src/car-models.test.ts` (unknown names ignored; a rejected load is reported).
- Check: `pnpm check`, then `pnpm build && pnpm test:e2e` with and without `public/models/cars/`. In `pnpm dev`, check cars in Code Vision.

### S-10 [S] · R-13 — Load physics at startup
- `src/main.ts`, before `  jackIn.addEventListener('click', () => {`: disable `jackIn`; `loadPhysics()` → `sim.physics = create(world)`; on failure `console.warn('[physics] Rapier failed to load; cars will not tumble', err)`; always re-enable `jackIn`.
- Preserve: the button stays visible and `#start-message` stays empty, because the smoke test checks both.
- Check: `pnpm build && pnpm test:e2e`.

### S-11 [O] · R-09, C-04, C-05 — Ragdolls
- `src/physics.ts`: ragdoll bodies and joints. `human-rig.ts` anchors: `  setRenderMode(mode: NeoRenderMode): void;` and `    setRenderMode(mode) {` (add `applyRagdoll` before each).
- `civilians.ts`: the state type line, `startCivilianRagdoll`, `recycleRagdoll`, the skips in C-05, and `sync`.
- `street.ts`: rules 6 and 9 and the dive-bomb on people.
- `src/main.ts`: pass `(id) => sim.physics?.ragdollPose(id) ?? null` to `civilianCrowd.sync`.
- Tests:
  - after 5 s every ragdoll body is finite, above −0.5 m, and within 1.5 m of the torso
  - knees bend only backward and elbows only forward (this also confirms the joint angle sign)
  - the 7th ragdoll returns `false` and that person flees
  - a ragdolled person is never returned by `claimNearestCivilian`
  - after 5 s the person walks again, upright, with zero root pitch and roll
  - `resetSimulation` mid-ragdoll leaves none
  - with `trafficCount: 0` and physics on, a dive-bombed person still falls, then walks again after 5 s
- Check: `pnpm vitest run src/physics.test.ts src/street.test.ts src/characters`.

### S-12 [O] · R-10, C-05 — Crossing
- `civilians.ts` anchors: `function walkAgent(agent: CivilianAgent, speed: number, dt: number): void {` and `    advanceSide(agent);`, per the corner and wait rules.
- Tests added to `src/characters/characters.test.ts`:
  - without `signals`, 60 s of positions equal a second system stepped through the four-argument call
  - with walk never allowed, nobody enters the roadway (within 7 m of a centreline) in 5 minutes
  - with real signals, at least one crossing happens in 5 minutes and each starts on walk
  - a fleeing person never enters `wait`
- Check: `pnpm vitest run src/characters`.

### S-13 [S] · R-11 — Sound and performance
- `src/audio.ts` anchors: `  onGameEvent(event: GameEvent): void;`, `  function onGameEvent(event: GameEvent): void {`, `    onGameEvent,`.
  - Hum: looping noise through a 140 Hz low-pass; gain = level × 0.12, 0 when paused.
  - Horn: two square oscillators at 370 and 466 Hz for 0.35 s, peak 0.12 × gain.
  - Crash: `playSlam`'s shape plus a 0.4 s band-pass noise burst from 3200 to 600 Hz, × gain.
- `src/feedback.ts`, before `    onDeath: () => {`: route `onTrafficEvent`. Gain = `max(0, 1 − distance / 80)`. A crash also spawns impact sparks.
- `src/main.ts`: hum level = sum over cars within 60 m of `(1 − d / 60) × speed / 11`, capped at 1. Silence it on pause next to `      sound?.setFlightWind(0, false, true);`.
- Performance (user at the keyboard): the constraint in §1, 60 s by day and by night, after wrecking 12 cars. If it fails, lower the counts in the stated order and record each number. If it passes with 65 FPS or more, try `CIVILIAN.count = 40` in a scratch run only and report the result, because a test fixes the crowd at 20.
- Check: `pnpm prerelease`.

### S-14 [S] · Close out
- Update `docs/specs/matrix-sandbox.md` (§9), write ADR 0005, and update the README controls line for `N`.
- Run `pnpm prerelease`, then `review-change` in a fresh context. Fix BLOCKING and IMPORTANT findings, run `engineering-handoff`, then delete this plan.

## 7. Verification matrix
- **R-01, R-02, R-03:** `src/atmosphere.test.ts` — S-03, S-04.
- **R-04, R-05:** `src/traffic.test.ts`, real logic and no doubles — S-05.
- **R-06:** `src/collision.test.ts` plus the unedited player, camera and projectile tests — S-06.
- **R-07, R-09:** `src/physics.test.ts` and `src/street.test.ts` with the real Rapier build — S-08, S-11.
- **R-08:** `src/street.test.ts` — S-07.
- **R-10:** `src/characters/characters.test.ts` — S-12.
- **R-11:** by ear: hum rises near traffic, a horn sounds after 6 s of blocking a car, all silent on Esc — S-13.
- **R-12:** `src/car-models.test.ts` and the smoke test with and without models — S-09.
- **R-13:** manual: block the Rapier chunk in DevTools; JACK IN becomes usable, one warning shows, and a kicked car brakes — S-10.
- **Layout unchanged:** `src/city.test.ts`, unedited — every step.
- **NF-02:** `e2e/smoke.spec.ts`, unedited — S-01, S-09, S-10, S-13.
- **Pause, hit-stop and Bullet Time:** `dt = 0` tests in S-03 and S-05, scale test in S-08, manual Esc check in S-13.
- **Performance:** manual, user at the keyboard — preflight and S-13.

## 8. Stop conditions
Stop and return to planning when:
- an anchor does not match exactly once, or a listed file changed since the baseline;
- Rapier fails to load, or its installed signatures differ from C-04;
- an existing test would need an edit, or a strictness setting would need loosening;
- a model's licence is missing or unclear;
- the baseline FPS is below 55, or the final target still fails after all three reductions;
- a step needs a rule or value this plan does not give.

Record any deviation against its step ID.

## 9. Durable doc target
- **`docs/specs/matrix-sandbox.md`:** update R-02, R-18 and R-19 and the module homes. Add R-01 to R-13 as **R-39 to R-51**, the C-01 values, the ownership rule (traffic owns driving cars; physics owns wrecks until recycled), the step order, and the performance results.
- **ADR 0005:** D-02, D-05, D-06, D-09, D-10 and D-11 with their reasons.
- The 17 December Neo plan still reserves ADR 0004 and R-34 to R-38. Check the highest numbers again before writing.
