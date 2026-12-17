import { Group, MathUtils, type Texture, Vector3 } from 'three';
import { blockMinCoord, mulberry32 } from '../city-layout';
import { resolveCollisions, type World } from '../collision';
import { CITY, CIVILIAN } from '../config';
import type { LoadedCharacterAsset } from './asset-loader';
import { createHumanoidActor, type HumanoidActor } from './human-rig';
import { type CharacterMaterialLibrary, CIVILIAN_PRESET_COUNT } from './materials';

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
  applyLoadedAsset(
    asset: LoadedCharacterAsset,
    envMap: Texture | null,
    envIntensity: number,
  ): void;
}

type Side = 0 | 1 | 2 | 3;

const SIDEWALK_OFFSET = 2.2;
const BLOCK_PITCH = CITY.blockSize + CITY.streetWidth;
const HEIGHT_MIN = 1.66;
const HEIGHT_MAX = 1.88;
const BLOCK_SEARCH = 2;
const PLACE_TRIES = 12;
const RECYCLE_MAX_RADIUS = CIVILIAN.activeRadius * 0.85;

const rngs = new WeakMap<CivilianSystem, () => number>();

function blockIndex(coord: number, count: number): number {
  return MathUtils.clamp(
    Math.floor((coord - CITY.streetWidth / 2) / BLOCK_PITCH + count / 2),
    0,
    count - 1,
  );
}

function perimeterCorner(
  agent: CivilianAgent,
  corner: number,
  out: { x: number; z: number },
): void {
  const minX = blockMinCoord(agent.blockX, CITY.blocksX) - SIDEWALK_OFFSET;
  const minZ = blockMinCoord(agent.blockZ, CITY.blocksZ) - SIDEWALK_OFFSET;
  const span = CITY.blockSize + SIDEWALK_OFFSET * 2;
  out.x = minX + (corner === 1 || corner === 2 ? span : 0);
  out.z = minZ + (corner === 2 || corner === 3 ? span : 0);
}

function targetCornerIndex(agent: CivilianAgent): number {
  return agent.perimeterDir > 0 ? (agent.perimeterSide + 1) % 4 : agent.perimeterSide;
}

function advanceSide(agent: CivilianAgent): void {
  const next = (agent.perimeterSide + (agent.perimeterDir > 0 ? 1 : 3)) % 4;
  agent.perimeterSide = next as Side;
}

function placeOnPerimeter(
  agent: CivilianAgent,
  world: World,
  anchor: Vector3,
  rng: () => number,
  minRadius: number,
  maxRadius: number,
): boolean {
  const centerX = blockIndex(anchor.x, CITY.blocksX);
  const centerZ = blockIndex(anchor.z, CITY.blocksZ);
  const a = { x: 0, z: 0 };
  const b = { x: 0, z: 0 };

  for (let attempt = 0; attempt < PLACE_TRIES; attempt += 1) {
    agent.blockX = MathUtils.clamp(
      centerX + Math.floor(rng() * (BLOCK_SEARCH * 2 + 1)) - BLOCK_SEARCH,
      0,
      CITY.blocksX - 1,
    );
    agent.blockZ = MathUtils.clamp(
      centerZ + Math.floor(rng() * (BLOCK_SEARCH * 2 + 1)) - BLOCK_SEARCH,
      0,
      CITY.blocksZ - 1,
    );
    const side = Math.floor(rng() * 4) as Side;
    perimeterCorner(agent, side, a);
    perimeterCorner(agent, (side + 1) % 4, b);
    const u = rng();
    const x = MathUtils.lerp(a.x, b.x, u);
    const z = MathUtils.lerp(a.z, b.z, u);
    const dist = Math.hypot(x - anchor.x, z - anchor.z);
    if (dist < minRadius || dist > maxRadius) continue;

    agent.perimeterSide = side;
    agent.perimeterDir = rng() < 0.5 ? -1 : 1;
    agent.pos.set(x, 0, z);
    resolveCollisions(world, agent.pos, CIVILIAN.radius);
    agent.vel.set(0, 0, 0);
    agent.state = 'walk';
    agent.stateTimer = 0;
    return true;
  }
  return false;
}

export function createCivilianSystem(
  world: World,
  seed = CITY.seed ^ 0x4c1b,
): CivilianSystem {
  const rng = mulberry32(seed);
  const origin = new Vector3();
  const system: CivilianSystem = { agents: [] };

  for (let index = 0; index < CIVILIAN.count; index += 1) {
    const agent: CivilianAgent = {
      id: `civilian-${index}`,
      index,
      pos: new Vector3(),
      vel: new Vector3(),
      yaw: 0,
      walkSpeed: MathUtils.lerp(CIVILIAN.walkSpeedMin, CIVILIAN.walkSpeedMax, rng()),
      height: MathUtils.lerp(HEIGHT_MIN, HEIGHT_MAX, rng()),
      presetIndex: Math.floor(rng() * CIVILIAN_PRESET_COUNT),
      state: 'walk',
      stateTimer: 0,
      blockX: 0,
      blockZ: 0,
      perimeterSide: 0,
      perimeterDir: 1,
      hazardOrigin: new Vector3(),
    };
    const placed = placeOnPerimeter(
      agent,
      world,
      origin,
      rng,
      CIVILIAN.spawnMinRadius,
      RECYCLE_MAX_RADIUS,
    );
    if (!placed) placeOnPerimeter(agent, world, origin, rng, 0, CIVILIAN.activeRadius);
    system.agents.push(agent);
  }

  rngs.set(system, rng);
  return system;
}

function headingDot(agent: CivilianAgent, dir: -1 | 1, away: Vector3): number {
  const corner = { x: 0, z: 0 };
  const saved = agent.perimeterDir;
  agent.perimeterDir = dir;
  perimeterCorner(agent, targetCornerIndex(agent), corner);
  agent.perimeterDir = saved;
  return (corner.x - agent.pos.x) * away.x + (corner.z - agent.pos.z) * away.z;
}

export function notifyCivilianHazard(
  system: CivilianSystem,
  kind: CivilianHazardKind,
  origin: Vector3,
): void {
  const away = new Vector3();
  for (const agent of system.agents) {
    if (agent.state === 'claimed') continue;
    const dist = Math.hypot(agent.pos.x - origin.x, agent.pos.z - origin.z);

    if (kind === 'launch') {
      if (dist <= CIVILIAN.lookUpRadius && agent.state !== 'flee') {
        agent.state = 'look_up';
        agent.stateTimer = CIVILIAN.lookUpSec;
      }
    } else if (dist <= CIVILIAN.panicRadius) {
      agent.state = 'flee';
      agent.stateTimer = CIVILIAN.fleeSec;
      agent.hazardOrigin.copy(origin);
      away.set(agent.pos.x - origin.x, 0, agent.pos.z - origin.z);
      agent.perimeterDir =
        headingDot(agent, 1, away) >= headingDot(agent, -1, away) ? 1 : -1;
    }
  }
}

function walkAgent(agent: CivilianAgent, speed: number, dt: number): void {
  const corner = { x: 0, z: 0 };
  let remaining = speed * dt;
  agent.vel.set(0, 0, 0);

  for (let pass = 0; pass < 2; pass += 1) {
    perimeterCorner(agent, targetCornerIndex(agent), corner);
    const dx = corner.x - agent.pos.x;
    const dz = corner.z - agent.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-6) {
      agent.yaw = Math.atan2(-dx, -dz);
      agent.vel.set((dx / dist) * speed, 0, (dz / dist) * speed);
    }
    if (dist > remaining) {
      agent.pos.x += (dx / dist) * remaining;
      agent.pos.z += (dz / dist) * remaining;
      return;
    }
    agent.pos.set(corner.x, 0, corner.z);
    remaining -= dist;
    advanceSide(agent);
  }
}

export function updateCivilians(
  system: CivilianSystem,
  world: World,
  playerPos: Vector3,
  worldDt: number,
): void {
  const rng = rngs.get(system) ?? Math.random;

  for (const agent of system.agents) {
    if (agent.state === 'claimed') continue;

    if (agent.state !== 'walk') {
      agent.stateTimer = Math.max(0, agent.stateTimer - worldDt);
      if (agent.stateTimer === 0) agent.state = 'walk';
    }

    if (agent.state === 'look_up') {
      agent.vel.set(0, 0, 0);
    } else {
      walkAgent(
        agent,
        agent.state === 'flee' ? CIVILIAN.fleeSpeed : agent.walkSpeed,
        worldDt,
      );
    }
    resolveCollisions(world, agent.pos, CIVILIAN.radius);

    const distToPlayer = Math.hypot(agent.pos.x - playerPos.x, agent.pos.z - playerPos.z);
    if (distToPlayer > CIVILIAN.activeRadius) {
      placeOnPerimeter(
        agent,
        world,
        playerPos,
        rng,
        CIVILIAN.spawnMinRadius,
        RECYCLE_MAX_RADIUS,
      );
    }
  }
}

export function claimNearestCivilian(
  system: CivilianSystem,
  pos: Vector3,
  maxRadius: number = CIVILIAN.activeRadius,
): ClaimedCivilian | null {
  let nearest: CivilianAgent | null = null;
  let nearestDist = maxRadius;
  for (const agent of system.agents) {
    if (agent.state === 'claimed') continue;
    const dist = agent.pos.distanceTo(pos);
    if (dist <= nearestDist) {
      nearest = agent;
      nearestDist = dist;
    }
  }
  if (!nearest) return null;

  nearest.state = 'claimed';
  nearest.stateTimer = 0;
  nearest.vel.set(0, 0, 0);
  return {
    id: nearest.id,
    index: nearest.index,
    pos: nearest.pos.clone(),
    yaw: nearest.yaw,
    height: nearest.height,
  };
}

/** Returns a 'claimed' slot to 'walk' on a sidewalk ≥ CIVILIAN.spawnMinRadius from playerPos; no-op if id unknown or not claimed. */
export function releaseCivilian(
  system: CivilianSystem,
  id: string,
  world: World,
  playerPos: Vector3,
): void {
  const agent = system.agents.find((a) => a.id === id);
  if (agent?.state !== 'claimed') {
    return;
  }
  const rng = rngs.get(system);
  if (!rng) {
    return;
  }
  const placed = placeOnPerimeter(
    agent,
    world,
    playerPos,
    rng,
    CIVILIAN.spawnMinRadius,
    RECYCLE_MAX_RADIUS,
  );
  if (!placed) {
    placeOnPerimeter(agent, world, playerPos, rng, 0, CIVILIAN.activeRadius);
  }
  agent.state = 'walk';
  agent.stateTimer = 0;
}

export function createCivilianCrowdRenderer(
  system: CivilianSystem,
  library: CharacterMaterialLibrary,
): CivilianCrowdRenderer {
  const group = new Group();
  const actors: HumanoidActor[] = [];

  function buildActor(
    agent: CivilianAgent,
    loadedAsset?: LoadedCharacterAsset,
    envMap: Texture | null = null,
    envIntensity = 1,
  ): HumanoidActor {
    const materials = library.civilianPresets[agent.presetIndex];
    if (!materials) throw new Error(`Missing civilian preset ${agent.presetIndex}`);
    return createHumanoidActor({
      materials,
      height: agent.height,
      hasSunglasses: agent.presetIndex % 2 === 0,
      loadedAsset,
      envMap,
      envIntensity,
    });
  }

  for (const agent of system.agents) {
    const actor = buildActor(agent);
    actors.push(actor);
    group.add(actor.root);
  }

  function sync(current: CivilianSystem, worldDt: number): void {
    current.agents.forEach((agent, i) => {
      const actor = actors[i];
      if (!actor) return;
      actor.root.visible = agent.state !== 'claimed';
      if (!actor.root.visible) return;
      actor.update(worldDt, {
        pos: agent.pos,
        yaw: agent.yaw,
        pitch: 0,
        horizontalSpeed: agent.vel.length(),
        verticalVel: 0,
        mode: 'ground',
        lookUp: agent.state === 'look_up',
        panicking: agent.state === 'flee',
      });
    });
  }

  function applyLoadedAsset(
    asset: LoadedCharacterAsset,
    envMap: Texture | null,
    envIntensity: number,
  ): void {
    system.agents.forEach((agent, i) => {
      const previous = actors[i];
      if (previous) group.remove(previous.root);
      const actor = buildActor(agent, asset, envMap, envIntensity);
      actors[i] = actor;
      group.add(actor.root);
    });
  }

  return { group, sync, applyLoadedAsset };
}
