import {
  AnimationClip,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  QuaternionKeyframeTrack,
  Texture,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { generateCityLayout, mulberry32 } from '../city-layout';
import { buildWorld, type World } from '../collision';
import { createCombatState } from '../combat';
import { CITY, CIVILIAN, COMBAT } from '../config';
import { CHAIN_DELAY, chainExtension, strikeKinematics } from '../strike-motion';
import {
  createStuntState,
  endStunt,
  type StuntKind,
  startStunt,
  stuntProgress,
} from '../stunts';
import {
  cloneLoadedCharacter,
  hasCharacterModel,
  loadCharacterAssets,
  parseAvailableCharacterModels,
  parseNeoClipEntries,
  ROOT_POSITION_TRACK,
  resolveMixamoBoneMap,
  stripRootMotion,
} from './asset-loader';
import {
  claimNearestCivilian,
  createCivilianCrowdRenderer,
  createCivilianSystem,
  notifyCivilianHazard,
  releaseCivilian,
  updateCivilians,
} from './civilians';
import {
  type Capsule,
  CLOTH_CALF_RADIUS,
  CLOTH_HIP_RADIUS,
  CLOTH_THIGH_RADIUS,
  COAT_COLS,
  COAT_ROWS,
  COAT_SEGMENT,
  createCoatCloth,
  resetCoatCloth,
  restPins,
  stepCoatCloth,
} from './coat-cloth';
import { buildProceduralHumanoidMesh, SHIN_FOOT_LEN } from './human-mesh';
import { createHumanoidActor, type HumanoidPoseInput } from './human-rig';
import { applyMartialArtsPose } from './martial-arts';
import { createCharacterMaterialLibrary } from './materials';
import { createNeoClipPlayer, selectNeoClip } from './neo-animation';
import { createPose } from './pose';
import { createStrikeTrail, stepStrikeTrail } from './strike-trail';

const NEO_MESH_BASELINE = 29;
const CIVILIAN_MESH_BASELINE = 26;
const MESH_HEADROOM = 4;
const TRIANGLE_BUDGET = 8000;

function countMeshesAndTris(root: Object3D): { meshes: number; tris: number } {
  let meshes = 0;
  let tris = 0;
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    meshes += 1;
    const geo = node.geometry;
    const index = geo.index;
    tris += index ? index.count / 3 : geo.attributes.position.count / 3;
  });
  return { meshes, tris };
}

function namedBone(name: string, parent: Object3D): Object3D {
  const bone = new Object3D();
  bone.name = name;
  parent.add(bone);
  return bone;
}

function collectRotationX(root: Object3D): number[] {
  const xs: number[] = [];
  root.traverse((o) => {
    xs.push(o.rotation.x);
  });
  return xs;
}

describe('asset-loader', () => {
  it('parses role files, ignores unrelated names, and dedupes', () => {
    expect(
      parseAvailableCharacterModels(['readme.txt', 'neo.glb', 'Civilian.GLB', 'neo']),
    ).toEqual(['civilian', 'neo']);
    expect(parseAvailableCharacterModels(['neo.glb.bak', 'neo2.glb'])).toEqual([]);
    expect(hasCharacterModel('neo', ['neo.glb'])).toBe(true);
    expect(hasCharacterModel('agent', ['neo.glb'])).toBe(false);
    expect(hasCharacterModel('neo', [])).toBe(false);
  });

  it('makes zero loader calls for an empty manifest', async () => {
    const loadGltf = vi.fn();
    const pack = await loadCharacterAssets([], loadGltf);

    expect(loadGltf).not.toHaveBeenCalled();
    expect(pack).toEqual({ models: {}, errors: [] });
  });

  it('loads only discovered roles from /models/<role>.glb', async () => {
    const scene = new Group();
    const animations: AnimationClip[] = [];
    const loadGltf = vi.fn().mockResolvedValue({ scene, animations });
    const pack = await loadCharacterAssets(['neo.glb', 'notes.txt'], loadGltf);

    expect(loadGltf).toHaveBeenCalledTimes(1);
    expect(loadGltf).toHaveBeenCalledWith('/models/neo.glb');
    expect(pack.models.neo).toEqual({ role: 'neo', scene, animations });
    expect(pack.errors).toEqual([]);
  });

  it('captures a corrupt .glb rejection into pack.errors without throwing', async () => {
    const loadGltf = vi.fn().mockRejectedValue(new Error('bad glb'));
    const pack = await loadCharacterAssets(['neo.glb'], loadGltf);

    expect(pack.models.neo).toBeUndefined();
    expect(pack.errors).toEqual([{ role: 'neo', message: 'bad glb' }]);
  });

  it('lists only known clip names under neo/anims', () => {
    expect(
      parseNeoClipEntries(['neo/anims/jab.glb', 'neo/anims/foo.glb', 'jab.glb']),
    ).toEqual(['jab']);
  });

  it('matches only the hips position track across Mixamo naming forms', () => {
    for (const name of [
      'mixamorigHips.position',
      'mixamorig:Hips.position',
      'mixamorig1Hips.position',
      'mixamorig_Hips.position',
      'Hips.position',
      'mixamorigHips_1.position',
    ]) {
      expect(ROOT_POSITION_TRACK.test(name), name).toBe(true);
    }
    expect(ROOT_POSITION_TRACK.test('mixamorigSpine.position')).toBe(false);
    expect(ROOT_POSITION_TRACK.test('mixamorigHips.quaternion')).toBe(false);
  });

  it('strips horizontal root motion and keeps the vertical axis without mutating input', () => {
    const rotation = () =>
      new QuaternionKeyframeTrack(
        'mixamorigHips.quaternion',
        [0, 1],
        [0, 0, 0, 1, 0, 1, 0, 0],
      );
    const yUp = new AnimationClip('y', 1, [
      new VectorKeyframeTrack('mixamorigHips.position', [0, 1], [0, 1, 0, 2, 3, 4]),
      rotation(),
    ]);
    const zUp = new AnimationClip('z', 1, [
      new VectorKeyframeTrack('mixamorigHips.position', [0, 1], [1, 2, 100, 5, 6, 90]),
    ]);

    const strippedY = stripRootMotion(yUp);
    expect(Array.from(strippedY.tracks[0]?.values ?? [])).toEqual([0, 1, 0, 0, 3, 0]);
    expect(Array.from(strippedY.tracks[1]?.values ?? [])).toEqual(
      Array.from(rotation().values),
    );
    expect(Array.from(stripRootMotion(zUp).tracks[0]?.values ?? [])).toEqual([
      1, 2, 100, 1, 2, 90,
    ]);
    expect(Array.from(yUp.tracks[0]?.values ?? [])).toEqual([0, 1, 0, 2, 3, 4]);
  });

  it('loads clips beside neo.glb and reports a failing clip without losing the model', async () => {
    const scene = new Group();
    const jab = new AnimationClip('mixamo.com', 1, []);
    const loadGltf = vi.fn(async (url: string) => {
      if (url.endsWith('cross.glb')) throw new Error('bad clip');
      return { scene, animations: url.includes('/anims/') ? [jab] : [] };
    });
    const pack = await loadCharacterAssets(
      ['neo.glb', 'neo/anims/Jab.glb', 'neo/anims/cross.glb'],
      loadGltf,
    );

    expect(loadGltf).toHaveBeenCalledWith('/models/neo/anims/Jab.glb');
    expect(Object.keys(pack.models.neo?.clips ?? {})).toEqual(['jab']);
    expect(pack.errors).toEqual([{ role: 'neo', message: 'clip cross: bad clip' }]);
  });

  it('loads no clips when neo.glb is absent', async () => {
    const loadGltf = vi.fn();
    await loadCharacterAssets(['neo/anims/jab.glb'], loadGltf);
    expect(loadGltf).not.toHaveBeenCalled();
  });

  it('resolves Mixamo bones with and without the colon prefix', () => {
    const root = new Group();
    const hips = namedBone('mixamorigHips', root);
    const foreArm = namedBone('mixamorig:LeftForeArm', hips);
    namedBone('Unrelated', hips);

    const bones = resolveMixamoBoneMap(root);
    expect(bones.hips).toBe(hips);
    expect(bones.leftForeArm).toBe(foreArm);
    expect(bones.head).toBeUndefined();
  });

  it('clones a loaded character with bones bound to the clone', () => {
    const scene = new Group();
    const hips = namedBone('mixamorigHips', scene);
    const asset = { role: 'neo' as const, scene, animations: [] };

    const cloned = cloneLoadedCharacter(asset);
    expect(cloned.root).not.toBe(scene);
    expect(cloned.bones.hips).toBeDefined();
    expect(cloned.bones.hips).not.toBe(hips);
  });
});

describe('procedural anatomy budget', () => {
  it('keeps Neo and civilian triangle/mesh counts within R-08', () => {
    const library = createCharacterMaterialLibrary();
    const neo = buildProceduralHumanoidMesh({
      materials: library.neo,
      height: 1.78,
      hasCoatTails: true,
      hasSunglasses: true,
    });
    const civilian = buildProceduralHumanoidMesh({
      materials: library.civilianPresets[0]!,
      height: 1.78,
      hasCoatTails: false,
      hasSunglasses: false,
    });
    const neoCount = countMeshesAndTris(neo.root);
    const civCount = countMeshesAndTris(civilian.root);
    expect(neoCount.tris).toBeLessThanOrEqual(TRIANGLE_BUDGET);
    expect(neoCount.meshes).toBeLessThanOrEqual(NEO_MESH_BASELINE + MESH_HEADROOM);
    expect(civCount.meshes).toBeLessThanOrEqual(CIVILIAN_MESH_BASELINE + MESH_HEADROOM);
  });

  it('builds civilians and agents without error and toggles hand grip', () => {
    const library = createCharacterMaterialLibrary();
    expect(() =>
      createHumanoidActor({ materials: library.civilianPresets[0]! }),
    ).not.toThrow();
    expect(() => createHumanoidActor({ materials: library.agent })).not.toThrow();
    const neo = createHumanoidActor({
      materials: library.neo,
      hasCoatTails: true,
      hasSunglasses: true,
    });
    const joints = neo.root.children[0]?.children[0];
    expect(joints).toBeDefined();
  });
});

describe('character materials', () => {
  it('gives Neo R-10 overrides while civilians keep the shared fabric sheen', () => {
    const library = createCharacterMaterialLibrary();
    expect(library.neo.coat.sheen).toBe(0.45);
    expect(library.neo.coat.sheenRoughness).toBe(0.65);
    expect(library.neo.coat.sheenColor.getHex()).toBe(0x5b6770);
    expect(library.neo.trouser.sheen).toBe(0.45);
    expect(library.neo.skin.sheen).toBe(0.35);
    expect(library.neo.skin.roughness).toBe(0.62);
    expect(library.neo.skin.clearcoat).toBe(0);
    expect(library.neo.glasses.metalness).toBe(0.9);
    expect(library.neo.glasses.roughness).toBe(0.05);
    expect(library.neo.glasses.clearcoat).toBe(1);
    expect(library.civilianPresets[0]!.coat.sheen).toBe(0.22);
    expect(library.civilianPresets).toHaveLength(6);

    const envMap = new Texture();
    library.setEnvironment(envMap, 1.15);
    for (const set of [library.neo, ...library.civilianPresets]) {
      expect(set.glasses.envMap).toBe(envMap);
      expect(set.glasses.envMapIntensity).toBeCloseTo(1.8 * 1.15, 10);
    }

    library.setEnvironment(null, 1);
    expect(library.neo.glasses.envMap).toBeNull();
  });

  it('exposes an agent set with a white shirt and environment-mapped glasses', () => {
    const library = createCharacterMaterialLibrary();
    expect(library.agent.shirt.color.getHex()).toBe(0xeceeea);
    expect(library.agent.coat.sheen).toBe(0.22);

    const envMap = new Texture();
    library.setEnvironment(envMap, 1);
    expect(library.agent.glasses.envMap).toBe(envMap);
  });
});

describe('coat cloth', () => {
  const library = createCharacterMaterialLibrary();
  const pins = restPins();
  const hip: Capsule = {
    a: new Vector3(0, 0, 0),
    b: new Vector3(0, -0.08, 0),
    r: CLOTH_HIP_RADIUS,
  };
  const thighs: Capsule[] = [
    {
      a: new Vector3(-0.1, -0.05, 0),
      b: new Vector3(-0.1, -0.45, 0),
      r: CLOTH_THIGH_RADIUS,
    },
    {
      a: new Vector3(0.1, -0.05, 0),
      b: new Vector3(0.1, -0.45, 0),
      r: CLOTH_THIGH_RADIUS,
    },
  ];
  const calves: Capsule[] = [
    {
      a: new Vector3(-0.1, -0.45, 0),
      b: new Vector3(-0.1, -0.85, 0),
      r: CLOTH_CALF_RADIUS,
    },
    {
      a: new Vector3(0.1, -0.45, 0),
      b: new Vector3(0.1, -0.85, 0),
      r: CLOTH_CALF_RADIUS,
    },
  ];
  const capsules = [hip, ...thighs, ...calves];

  function particleInside(pos: Float32Array, cap: Capsule): boolean {
    // Row 0 is pinned at the waist; hip capsules may overlap pins by design.
    for (let r = 1; r < COAT_ROWS; r += 1) {
      if (cap.r >= 0.17 && r > 2) continue;
      for (let c = 0; c < COAT_COLS; c += 1) {
        const i = (r * COAT_COLS + c) * 3;
        const px = pos[i]!;
        const py = pos[i + 1]!;
        const pz = pos[i + 2]!;
        const abx = cap.b.x - cap.a.x;
        const aby = cap.b.y - cap.a.y;
        const abz = cap.b.z - cap.a.z;
        const apx = px - cap.a.x;
        const apy = py - cap.a.y;
        const apz = pz - cap.a.z;
        const abLenSq = abx * abx + aby * aby + abz * abz;
        let t = abLenSq > 1e-12 ? (apx * abx + apy * aby + apz * abz) / abLenSq : 0;
        t = Math.min(1, Math.max(0, t));
        const dx = px - (cap.a.x + abx * t);
        const dy = py - (cap.a.y + aby * t);
        const dz = pz - (cap.a.z + abz * t);
        if (Math.hypot(dx, dy, dz) < cap.r - 1e-4) return true;
      }
    }
    return false;
  }

  function maxVerticalError(pos: Float32Array): number {
    let maxErr = 0;
    for (let c = 0; c < COAT_COLS; c += 1) {
      for (let r = 0; r < COAT_ROWS - 1; r += 1) {
        const i = (r * COAT_COLS + c) * 3;
        const j = ((r + 1) * COAT_COLS + c) * 3;
        const dist = Math.hypot(
          pos[j]! - pos[i]!,
          pos[j + 1]! - pos[i + 1]!,
          pos[j + 2]! - pos[i + 2]!,
        );
        maxErr = Math.max(maxErr, Math.abs(dist - COAT_SEGMENT) / COAT_SEGMENT);
      }
    }
    return maxErr;
  }

  function meanBottomZ(pos: Float32Array): number {
    let sum = 0;
    const r = COAT_ROWS - 1;
    for (let c = 0; c < COAT_COLS; c += 1) sum += pos[(r * COAT_COLS + c) * 3 + 2]!;
    return sum / COAT_COLS;
  }

  function stepScenario(
    velocityLocal: Vector3,
    yawRate = 0,
    flight = 0,
    steps = 120,
    accelLocal = new Vector3(),
  ) {
    const coat = createCoatCloth(library.neo.coat);
    resetCoatCloth(coat, pins);
    const restZ = meanBottomZ(coat.pos);
    for (let i = 0; i < steps; i += 1) {
      stepCoatCloth(
        coat,
        { velocityLocal, accelLocal, yawRate, flight, legCapsules: capsules, pins },
        1 / 60,
      );
    }
    return { coat, restZ };
  }

  it('keeps particles outside capsules and vertical segments within ±10%', () => {
    const scenarios = [
      stepScenario(new Vector3()),
      stepScenario(new Vector3(0, 0, -12)),
      stepScenario(new Vector3(0, -30, 0)),
      stepScenario(new Vector3(), 4 * Math.PI),
    ];
    for (const { coat } of scenarios) {
      for (const cap of capsules) expect(particleInside(coat.pos, cap)).toBe(false);
      expect(maxVerticalError(coat.pos)).toBeLessThanOrEqual(0.1);
    }
  });

  it('survives a body-only spin wrap without exploding particle speed', () => {
    const coat = createCoatCloth(library.neo.coat);
    resetCoatCloth(coat, pins);
    const movingPins = pins.slice();
    let maxSpeed = 0;
    for (let i = 0; i < 4; i += 1) {
      const before = coat.pos.slice();
      // Pins stay fixed in root space during bodyYaw spin (hips under body).
      stepCoatCloth(
        coat,
        {
          velocityLocal: new Vector3(),
          accelLocal: new Vector3(),
          yawRate: 0,
          flight: 0,
          legCapsules: capsules,
          pins: movingPins,
        },
        0.013,
      );
      for (let p = 0; p < coat.pos.length; p += 3) {
        const dist = Math.hypot(
          coat.pos[p]! - before[p]!,
          coat.pos[p + 1]! - before[p + 1]!,
          coat.pos[p + 2]! - before[p + 2]!,
        );
        maxSpeed = Math.max(maxSpeed, dist / 0.013);
      }
    }
    expect(maxSpeed).toBeLessThan(40);
    for (const cap of capsules) expect(particleInside(coat.pos, cap)).toBe(false);
  });

  it('trails backward when running and clamps a velocity discontinuity', () => {
    const run = stepScenario(new Vector3(0, 0, -12), 0, 0, 120);
    expect(meanBottomZ(run.coat.pos)).toBeGreaterThan(run.restZ + 0.15);

    const coat = createCoatCloth(library.neo.coat);
    resetCoatCloth(coat, pins);
    stepCoatCloth(
      coat,
      {
        velocityLocal: new Vector3(0, 0, -16),
        accelLocal: new Vector3(),
        yawRate: 0,
        flight: 0,
        legCapsules: capsules,
        pins,
      },
      1 / 60,
    );
    const before = coat.pos.slice();
    stepCoatCloth(
      coat,
      {
        velocityLocal: new Vector3(),
        accelLocal: new Vector3(0, 0, 960),
        yawRate: 0,
        flight: 0,
        legCapsules: capsules,
        pins,
      },
      1 / 60,
    );
    let maxMove = 0;
    for (let p = 0; p < coat.pos.length; p += 3) {
      maxMove = Math.max(
        maxMove,
        Math.hypot(
          coat.pos[p]! - before[p]!,
          coat.pos[p + 1]! - before[p + 1]!,
          coat.pos[p + 2]! - before[p + 2]!,
        ),
      );
    }
    expect(maxMove).toBeLessThanOrEqual(0.25);
  });

  it('no-ops on dt = 0 and reset restores rest drape', () => {
    const coat = createCoatCloth(library.neo.coat);
    resetCoatCloth(coat, pins);
    stepCoatCloth(
      coat,
      {
        velocityLocal: new Vector3(0, 0, -12),
        accelLocal: new Vector3(),
        yawRate: 0,
        flight: 0,
        legCapsules: capsules,
        pins,
      },
      1 / 60,
    );
    const moved = coat.pos.slice();
    stepCoatCloth(
      coat,
      {
        velocityLocal: new Vector3(0, 0, -12),
        accelLocal: new Vector3(),
        yawRate: 0,
        flight: 0,
        legCapsules: capsules,
        pins,
      },
      0,
    );
    expect([...coat.pos]).toEqual([...moved]);
    resetCoatCloth(coat, pins);
    expect([...coat.prev]).toEqual([...coat.pos]);
    expect(coat.accumulator).toBe(0);
  });

  it('hides the skirt in shadow-only via dedicated materials', () => {
    const actor = createHumanoidActor({
      materials: library.neo,
      hasCoatTails: true,
      hasSunglasses: true,
    });
    expect(actor.coat).not.toBeNull();
    actor.setRenderMode('shadow-only');
    const mat = actor.coat!.mesh.material as { colorWrite: boolean };
    expect(mat.colorWrite).toBe(false);
  });
});

describe('strike trail', () => {
  it('emits only for kick/finisher snap-hold, fades, and clears on limb change', () => {
    const trail = createStrikeTrail();
    const root = new Group();
    root.add(trail.mesh);
    const proximal = new Group();
    const distal = new Group();
    root.add(proximal, distal);
    proximal.position.set(0, 1, 0);
    distal.position.set(0, 0.5, 0);
    root.updateWorldMatrix(true, true);

    const kick = createCombatState();
    kick.action = 'kick';
    kick.phase = 'active';
    kick.phaseDuration = COMBAT.kickActiveSec;
    kick.phaseTime = COMBAT.strikePeakFraction * COMBAT.kickActiveSec;

    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    distal.position.set(0, 0.45, 0.05);
    root.updateWorldMatrix(true, true);
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.count).toBeGreaterThanOrEqual(2);
    expect(trail.mesh.visible).toBe(true);

    const mat = trail.mesh.material as { opacity: number };
    for (let i = 0; i < 20; i += 1) {
      kick.phase = 'recovery';
      stepStrikeTrail(trail, {
        combat: kick,
        renderMode: 'visible',
        root,
        proximal,
        distal,
        dt: 0.02,
      });
    }
    expect(mat.opacity).toBe(0);
    expect(trail.mesh.visible).toBe(false);

    trail.clear();
    kick.phase = 'active';
    kick.phaseTime = COMBAT.strikePeakFraction * COMBAT.kickActiveSec;
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'shadow-only',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.mesh.visible).toBe(false);

    const finisher = createCombatState();
    finisher.action = 'punch';
    finisher.comboStep = COMBAT.comboSteps;
    finisher.phase = 'active';
    finisher.phaseDuration = COMBAT.strikeActiveSec;
    finisher.phaseTime = COMBAT.strikePeakFraction * COMBAT.strikeActiveSec;
    stepStrikeTrail(trail, {
      combat: finisher,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.count).toBeGreaterThan(0);
    const afterFinisher = trail.count;

    kick.phase = 'windup';
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.count).toBe(0);
    expect(afterFinisher).toBeGreaterThan(0);
  });

  it('keeps earlier samples in world space when the root moves', () => {
    const trail = createStrikeTrail();
    const root = new Group();
    root.add(trail.mesh);
    const proximal = new Group();
    const distal = new Group();
    root.add(proximal, distal);
    proximal.position.set(0, 1, 0);
    distal.position.set(0, 0.5, 0);

    const kick = createCombatState();
    kick.action = 'kick';
    kick.phase = 'active';
    kick.phaseDuration = COMBAT.kickActiveSec;
    kick.phaseTime = COMBAT.strikePeakFraction * COMBAT.kickActiveSec;

    root.position.set(0, 0, 0);
    root.updateWorldMatrix(true, true);
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    const firstWorldY = trail.samples[1] ?? 0;

    root.position.set(1, 0, 0);
    root.updateWorldMatrix(true, true);
    proximal.position.set(0, 1.1, 0);
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.samples[1]).toBeCloseTo(firstWorldY, 5);
    expect(trail.count).toBe(2);
  });

  it('fades on realDt even when rig dt is 0 (hit-stop)', () => {
    const trail = createStrikeTrail();
    const root = new Group();
    root.add(trail.mesh);
    const proximal = new Group();
    const distal = new Group();
    root.add(proximal, distal);
    proximal.position.set(0, 1, 0);
    distal.position.set(0, 0.5, 0);
    root.updateWorldMatrix(true, true);

    const kick = createCombatState();
    kick.action = 'kick';
    kick.phase = 'active';
    kick.phaseDuration = COMBAT.kickActiveSec;
    kick.phaseTime = COMBAT.strikePeakFraction * COMBAT.kickActiveSec;

    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    stepStrikeTrail(trail, {
      combat: kick,
      renderMode: 'visible',
      root,
      proximal,
      distal,
      dt: 1 / 60,
    });
    expect(trail.count).toBeGreaterThanOrEqual(2);

    kick.phase = 'recovery';
    for (let i = 0; i < 8; i += 1) {
      stepStrikeTrail(trail, {
        combat: kick,
        renderMode: 'visible',
        root,
        proximal,
        distal,
        dt: 0,
        realDt: 0.02,
      });
    }
    const mat = trail.mesh.material as { opacity: number };
    expect(mat.opacity).toBe(0);
  });
});

describe('humanoid actor', () => {
  const flightInput = (
    overrides: Partial<HumanoidPoseInput> = {},
  ): HumanoidPoseInput => ({
    pos: new Vector3(1, 2, 3),
    yaw: 0.5,
    pitch: 0,
    horizontalSpeed: 220,
    verticalVel: 0,
    mode: 'flying',
    ...overrides,
  });

  it('follows pos and yaw and lays horizontal in supersonic flight', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo, hasCoatTails: true });
    for (let i = 0; i < 240; i += 1) actor.update(1 / 60, flightInput());

    const body = actor.root.children[0];
    expect(actor.root.position.toArray()).toEqual([1, 2, 3]);
    expect(actor.root.rotation.y).toBe(0.5);
    expect(body?.rotation.x).toBeCloseTo(-Math.PI / 2, 2);
    expect(actor.usingGlb).toBe(false);
  });

  it('builds without attachments without logging a console error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const library = createCharacterMaterialLibrary();
    createHumanoidActor({ materials: library.neo });
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('stays upright on the ground and animates a punch without throwing', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo });
    const combat = createCombatState();
    combat.action = 'punch';
    combat.phase = 'active';
    combat.phaseDuration = 0.07;
    combat.phaseTime = 0.05;
    combat.comboStep = 1;
    for (let i = 0; i < 30; i += 1) {
      actor.update(1 / 60, flightInput({ mode: 'ground', horizontalSpeed: 7, combat }));
    }
    expect(actor.root.children[0]?.rotation.x).toBeCloseTo(0, 5);
    let maxArmPitch = 0;
    actor.root.traverse((obj) => {
      maxArmPitch = Math.max(maxArmPitch, Math.abs(obj.rotation.x));
    });
    expect(maxArmPitch).toBeGreaterThan(0.4);
  });

  it('keeps rendered stance-foot slip ≤ 5% at running speed', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo, hasCoatTails: true });
    const jointsRoot = actor.root.children[0]?.children[0];
    const hips = jointsRoot?.children.find(
      (c) => c instanceof Group && c.position.y > 0.5,
    );
    const rightUp = hips?.children.find((c) => c instanceof Group && c.position.x > 0.05);
    const rightLower = rightUp?.children.find(
      (c) => c instanceof Group && c.position.y < -0.3,
    );
    expect(rightUp).toBeDefined();
    expect(rightLower).toBeDefined();

    const v = 7;
    const dt = 1 / 120;
    const foot = new Vector3();
    let slipAccum = 0;
    let samples = 0;
    let prevFootZ: number | null = null;

    for (let i = 0; i < 400; i += 1) {
      actor.update(dt, {
        pos: new Vector3(0, 0, -v * i * dt),
        yaw: 0,
        pitch: 0,
        horizontalSpeed: v,
        verticalVel: 0,
        mode: 'ground',
      });
      actor.root.updateWorldMatrix(true, true);
      if (!rightLower) continue;

      foot.set(0, -SHIN_FOOT_LEN, 0);
      rightLower.localToWorld(foot);
      const inStance = Math.abs(rightLower.rotation.x) < 0.05;
      if (prevFootZ !== null && inStance) {
        slipAccum += Math.abs((foot.z - prevFootZ) / dt);
        samples += 1;
      }
      prevFootZ = inStance ? foot.z : null;
    }

    expect(samples).toBeGreaterThan(20);
    expect(slipAccum / samples).toBeLessThanOrEqual(0.05 * v + 0.05);
  });

  it('leans spine farther when Bullet Time is active with backward move', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo });
    const sampleSpinePitch = (forwardMove: number): number => {
      for (let i = 0; i < 40; i += 1) {
        actor.update(
          1 / 60,
          flightInput({
            mode: 'ground',
            horizontalSpeed: 0,
            bulletTimeActive: true,
            forwardMove,
          }),
        );
      }
      let pitch = 0;
      actor.root.traverse((obj) => {
        if (obj.children.length > 0) {
          pitch = Math.max(pitch, obj.rotation.x);
        }
      });
      return pitch;
    };
    const idleLean = sampleSpinePitch(0);
    const backLean = sampleSpinePitch(-1);
    expect(backLean).toBeGreaterThan(idleLean + 0.05);
  });

  it('parents head attachments inside the actor root', () => {
    const library = createCharacterMaterialLibrary();
    const marker = new Object3D();
    const actor = createHumanoidActor({
      materials: library.agent,
      attachments: { head: [marker] },
    });

    expect(marker.parent).not.toBeNull();
    let ancestor: Object3D | null = marker.parent;
    while (ancestor && ancestor !== actor.root) ancestor = ancestor.parent;
    expect(ancestor).toBe(actor.root);
  });

  it('raises and extends the attached right hand only while aiming', () => {
    const library = createCharacterMaterialLibrary();
    const sampleProbe = (aiming: boolean): Vector3 => {
      const probe = new Object3D();
      const actor = createHumanoidActor({
        materials: library.agent,
        attachments: { rightHand: [probe] },
      });
      const input = flightInput({
        pos: new Vector3(0, 0, 0),
        yaw: 0,
        mode: 'ground',
        horizontalSpeed: 0,
        aiming,
      });
      for (let i = 0; i < 60; i += 1) actor.update(1 / 60, input);
      actor.root.updateMatrixWorld(true);
      return probe.getWorldPosition(new Vector3());
    };

    const aimed = sampleProbe(true);
    expect(aimed.y).toBeGreaterThanOrEqual(1.25);
    expect(aimed.z).toBeLessThan(-0.3);
    expect(sampleProbe(false).y).toBeLessThan(1.1);
  });

  it('isolates shadow-only to Neo materials and restores visible', () => {
    const library = createCharacterMaterialLibrary();
    const neo = createHumanoidActor({ materials: library.neo });
    const preset = library.civilianPresets[0];
    expect(preset).toBeDefined();

    neo.setRenderMode('shadow-only');
    expect(neo.renderMode).toBe('shadow-only');
    for (const material of library.neo.all) {
      expect(material.colorWrite).toBe(false);
      expect(material.depthWrite).toBe(false);
    }
    expect(preset?.coat.colorWrite).toBe(true);
    expect(preset?.coat.depthWrite).toBe(true);

    neo.setRenderMode('visible');
    expect(library.neo.coat.colorWrite).toBe(true);
  });

  it('wraps a loaded .glb, upgrades its materials, and honors render mode', () => {
    const library = createCharacterMaterialLibrary();
    const scene = new Group();
    const material = new MeshStandardMaterial();
    scene.add(new Mesh(new BoxGeometry(), material));
    const envMap = new Texture();

    const actor = createHumanoidActor({
      materials: library.neo,
      loadedAsset: { role: 'neo', scene, animations: [] },
      envMap,
      envIntensity: 0.5,
    });
    actor.update(1 / 60, flightInput({ mode: 'ground', horizontalSpeed: 0 }));
    actor.setRenderMode('shadow-only');

    expect(actor.usingGlb).toBe(true);
    expect(material.envMap).toBe(envMap);
    expect(material.envMapIntensity).toBe(0.5);
    expect(material.colorWrite).toBe(false);
    expect(library.neo.skin.colorWrite).toBe(true);
  });
});

describe('martial arts pose', () => {
  function punchAt(
    comboStep: number,
    phase: 'windup' | 'active' | 'recovery',
    t: number,
  ) {
    const combat = createCombatState();
    combat.action = 'punch';
    combat.comboStep = comboStep;
    combat.phase = phase;
    combat.phaseDuration =
      phase === 'windup'
        ? COMBAT.strikeWindupSec
        : phase === 'active'
          ? COMBAT.strikeActiveSec
          : COMBAT.strikeRecoverySec;
    combat.phaseTime = t * combat.phaseDuration;
    const pose = createPose();
    applyMartialArtsPose(pose, {
      combat,
      kin: strikeKinematics(combat),
      stanceActive: true,
      bulletTime: false,
      forwardMove: 0,
      strafeMove: 0,
      clock: 0,
    });
    return { pose, combat, kin: strikeKinematics(combat) };
  }

  it('extends the jab past coil at peak and drops hips', () => {
    const coil = punchAt(1, 'windup', 1);
    const peak = punchAt(1, 'active', COMBAT.strikePeakFraction);
    expect(peak.pose.leftArm[0]).toBeGreaterThanOrEqual(1.45);
    expect(peak.pose.hips[1]).toBeLessThan(coil.pose.hips[1]);
  });

  it('elbows with torso yaw delta −1.05', () => {
    const coil = punchAt(3, 'windup', 1);
    const peak = punchAt(3, 'active', COMBAT.strikePeakFraction);
    const torso = (p: typeof coil.pose) => p.hips[1] + p.spine[1] + p.chest[1];
    expect(torso(peak.pose) - torso(coil.pose)).toBeCloseTo(-1.05, 2);
  });

  it('spots the back-fist head in the spin direction then faces target at peak', () => {
    const early = punchAt(4, 'active', 0.2);
    const peak = punchAt(4, 'active', COMBAT.strikePeakFraction);
    const hold = punchAt(4, 'active', 1);
    expect(early.pose.neck[1]).toBeLessThan(0);
    expect(peak.pose.neck[1]).toBeCloseTo(0, 2);
    expect(hold.pose.neck[1]).toBeCloseTo(0, 5);
  });

  it('trails Bullet Time dodge arms outward', () => {
    const pose = createPose();
    applyMartialArtsPose(pose, {
      combat: createCombatState(),
      kin: strikeKinematics(createCombatState()),
      stanceActive: false,
      bulletTime: true,
      forwardMove: -1,
      strafeMove: 0,
      clock: 0,
    });
    expect(pose.leftArm[2]).toBeLessThan(0);
    expect(pose.rightArm[2]).toBeGreaterThan(0);
  });

  it('back-fist reaches −2π at hold and wraps stored yaw on recovery', () => {
    const hold = punchAt(4, 'active', 1);
    expect(hold.pose.bodyYaw).toBeCloseTo(-Math.PI * 2, 5);

    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo });
    const combat = createCombatState();
    combat.action = 'punch';
    combat.comboStep = 4;
    combat.phase = 'active';
    combat.phaseDuration = COMBAT.strikeActiveSec;
    combat.phaseTime = COMBAT.strikeActiveSec;
    const input = {
      pos: new Vector3(),
      yaw: 0,
      pitch: 0,
      horizontalSpeed: 0,
      verticalVel: 0,
      mode: 'ground' as const,
      combat,
    };
    actor.update(1 / 60, input);
    const body = actor.root.children[0]!;
    const holdYaw = body.rotation.y;
    expect(holdYaw).toBeCloseTo(-Math.PI * 2, 2);

    combat.phase = 'recovery';
    combat.phaseDuration = COMBAT.finisherRecoverySec;
    combat.phaseTime = 0;
    actor.update(1 / 60, input);
    // Wrap must snap −2π → 0 on the first recovery frame. Shortest-angle
    // damping alone leaves bodyYaw at −2π (delta to 0 wraps to 0).
    expect(Math.abs(body.rotation.y)).toBeLessThan(0.05);
    expect(Math.abs(holdYaw - body.rotation.y)).toBeGreaterThan(5);

    const yawSamples: number[] = [Math.abs(body.rotation.y)];
    for (let i = 0; i < 19; i += 1) {
      actor.update(1 / 60, input);
      yawSamples.push(Math.abs(body.rotation.y));
    }
    for (let i = 1; i < yawSamples.length; i += 1) {
      expect(yawSamples[i]!).toBeLessThanOrEqual(yawSamples[i - 1]! + 1e-4);
    }
  });

  it('vibrates the distal joint during hit-stop even when dt is 0', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo });
    const combat = createCombatState();
    combat.action = 'punch';
    combat.comboStep = 1;
    combat.phase = 'active';
    combat.phaseDuration = COMBAT.strikeActiveSec;
    combat.phaseTime = COMBAT.strikeActiveSec;
    const input = {
      pos: new Vector3(),
      yaw: 0,
      pitch: 0,
      horizontalSpeed: 0,
      verticalVel: 0,
      mode: 'ground' as const,
      combat,
    };
    const vibeAt = (h: number) =>
      0.03 * (h / COMBAT.hitStopSec) * Math.sin(h * Math.PI * 2 * 45);

    combat.hitStopTimer = COMBAT.hitStopSec;
    actor.update(0, input);
    const xsHigh = collectRotationX(actor.root);
    expect(Math.abs(vibeAt(COMBAT.hitStopSec))).toBeGreaterThan(1e-4);

    combat.hitStopTimer = COMBAT.hitStopSec * 0.5;
    actor.update(0, input);
    const xsMid = collectRotationX(actor.root);
    const delta = xsMid.map((x, i) => x - (xsHigh[i] ?? 0));
    expect(
      delta.some(
        (d) =>
          Math.abs(d - (vibeAt(COMBAT.hitStopSec * 0.5) - vibeAt(COMBAT.hitStopSec))) <
          1e-5,
      ),
    ).toBe(true);

    combat.hitStopTimer = 0;
    actor.update(0, input);
    const xsZero = collectRotationX(actor.root);
    const cleared = xsZero.map((x, i) => x - (xsMid[i] ?? 0));
    expect(
      cleared.some((d) => Math.abs(d + vibeAt(COMBAT.hitStopSec * 0.5)) < 1e-5),
    ).toBe(true);
  });

  it('roundhouse peaks near bodyYaw 1.57', () => {
    const combat = createCombatState();
    combat.action = 'kick';
    combat.kickVariant = 'roundhouse';
    combat.phase = 'active';
    combat.phaseDuration = COMBAT.kickActiveSec;
    combat.phaseTime = COMBAT.strikePeakFraction * COMBAT.kickActiveSec;
    const pose = createPose();
    applyMartialArtsPose(pose, {
      combat,
      kin: strikeKinematics(combat),
      stanceActive: true,
      bulletTime: false,
      forwardMove: 0,
      strafeMove: 0,
      clock: 0,
    });
    expect(pose.bodyYaw).toBeCloseTo(1.57, 2);
  });

  it('keeps jab silhouette under Bullet Time and adds dodge lean on top', () => {
    const combat = createCombatState();
    combat.action = 'punch';
    combat.comboStep = 1;
    combat.phase = 'active';
    combat.phaseDuration = COMBAT.strikeActiveSec;
    combat.phaseTime = COMBAT.strikePeakFraction * COMBAT.strikeActiveSec;
    const pose = createPose();
    applyMartialArtsPose(pose, {
      combat,
      kin: strikeKinematics(combat),
      stanceActive: true,
      bulletTime: true,
      forwardMove: -1,
      strafeMove: 0.5,
      clock: 0,
    });
    expect(pose.leftArm[0]).toBeGreaterThanOrEqual(1.45);
    expect(pose.spine[0]).toBeGreaterThan(0.5);
    expect(pose.spine[2]).toBeCloseTo(-0.275, 2);
  });

  it('bounces stance hips at 2 Hz relative to the idle clock rate', () => {
    const combat = createCombatState();
    const sample = (clock: number) => {
      const pose = createPose();
      applyMartialArtsPose(pose, {
        combat,
        kin: strikeKinematics(combat),
        stanceActive: true,
        bulletTime: false,
        forwardMove: 0,
        strafeMove: 0,
        clock,
      });
      return pose.hipsOffset[1];
    };
    // Idle clock rate 2.2 → clock = 2.2·t; bounce uses sin(clock/2.2 · 4π) = sin(4π·t).
    // Period 0.5 s → Δclock = 1.1; quarter-period peak at t = 0.125 → clock = 0.275.
    expect(sample(0)).toBeCloseTo(sample(1.1), 5);
    expect(Math.abs(sample(0.275) - sample(0))).toBeGreaterThan(0.01);
  });

  it('chains hips before forearm at snapT = 0.3', () => {
    const combat = createCombatState();
    combat.action = 'punch';
    combat.comboStep = 1;
    combat.phase = 'active';
    combat.phaseDuration = COMBAT.strikeActiveSec;
    combat.phaseTime = 0.3 * COMBAT.strikePeakFraction * COMBAT.strikeActiveSec;
    const pose = createPose();
    applyMartialArtsPose(pose, {
      combat,
      kin: strikeKinematics(combat),
      stanceActive: true,
      bulletTime: false,
      forwardMove: 0,
      strafeMove: 0,
      clock: 0,
    });
    const kin = strikeKinematics(combat);
    expect(kin.stage).toBe('snap');
    expect(kin.stageT).toBeCloseTo(0.3, 2);
    const hipsAmt = chainExtension(0.3, CHAIN_DELAY.pelvis);
    const distalAmt = chainExtension(0.3, CHAIN_DELAY.distal);
    expect(hipsAmt).toBeGreaterThan(0.5);
    expect(distalAmt).toBeLessThan(0.1);
    expect(Math.abs(pose.hips[1] - -0.5)).toBeGreaterThan(
      Math.abs(pose.leftForeArm[0] - 1.3) * 0.5,
    );
  });
});

describe('neo clips', () => {
  const clipNamed = (name: string) =>
    new AnimationClip(name, 1, [
      new VectorKeyframeTrack('mixamorigSpine.position', [0, 1], [0, 0, 0, 0, 1, 0]),
    ]);
  const rigWithSpine = () => {
    const root = new Group();
    namedBone('mixamorigSpine', root);
    return root;
  };
  const still: HumanoidPoseInput = {
    pos: new Vector3(),
    yaw: 0,
    pitch: 0,
    horizontalSpeed: 0,
    verticalVel: 0,
    mode: 'ground',
  };
  const striking = (action: 'punch' | 'kick') => {
    const combat = createCombatState();
    combat.action = action;
    combat.phase = 'active';
    combat.phaseDuration = 0.07;
    combat.phaseTime = 0.035;
    combat.comboStep = 1;
    return combat;
  };

  it('selects a clip from combat, movement and stance state', () => {
    const pick = (
      input: Partial<HumanoidPoseInput>,
      combat = createCombatState(),
      stance = false,
    ) => selectNeoClip({ ...still, ...input }, combat, strikeKinematics(combat), stance);
    const guard = createCombatState();
    guard.guarding = true;
    const roundhouse = striking('kick');
    roundhouse.kickVariant = 'roundhouse';
    const finisher = striking('punch');
    finisher.comboStep = COMBAT.comboSteps;

    expect(pick({}, guard)).toBe('guard');
    expect(pick({}, striking('punch'))).toBe('jab');
    expect(pick({}, finisher)).toBe('hook');
    expect(pick({}, roundhouse)).toBe('kick_roundhouse');
    expect(pick({}, createCombatState(), true)).toBe('combat_idle');
    expect(pick({})).toBe('idle');
    expect(pick({ horizontalSpeed: 1.5 })).toBe('walk');
    expect(pick({ horizontalSpeed: 7 })).toBe('run');
    expect(pick({ mode: 'flying' })).toBe('fly_hover');
    expect(pick({ mode: 'flying', horizontalSpeed: 220 })).toBe('fly_fast');
  });

  it('scrubs strike clips to combat progress and falls back when a clip is missing', () => {
    const root = rigWithSpine();
    const push = clipNamed('push');
    const idle = clipNamed('idle');
    const player = createNeoClipPlayer(root, { kick_push: push, idle });
    const combat = striking('kick');
    const kin = strikeKinematics(combat);

    expect(player.update('kick_roundhouse', kin, 0, 1 / 60)).toBe(true);
    const action = player.mixer.existingAction(push);
    expect(action?.paused).toBe(true);
    expect(action?.time).toBeCloseTo(kin.progress * push.duration, 6);
    player.update('kick_roundhouse', { ...kin, progress: 1 }, 0, 1 / 60);
    expect(action?.time).toBeCloseTo(0.999, 6);

    player.update('idle', strikeKinematics(createCombatState()), 0, 1 / 60);
    expect(player.mixer.existingAction(idle)?.paused).toBe(false);
  });

  it('crossfades 0.08 s into combat clips and 0.2 s into locomotion clips', () => {
    const jab = clipNamed('jab');
    const walk = clipNamed('walk');
    const player = createNeoClipPlayer(rigWithSpine(), { jab, walk });
    const kin = strikeKinematics(createCombatState());
    const weight = (clip: AnimationClip) =>
      player.mixer.existingAction(clip)?.getEffectiveWeight();
    const advance = (name: 'jab' | 'walk', sec: number) => {
      player.update(name, kin, 1.5, sec);
    };

    advance('walk', 0.5);
    advance('jab', 0);
    advance('jab', 0.04);
    expect(weight(jab)).toBeCloseTo(0.5, 2);
    advance('jab', 0.1);
    advance('walk', 0);
    advance('walk', 0.1);
    expect(weight(walk)).toBeCloseTo(0.5, 2);
  });

  it('reports false when nothing in the fallback chain exists', () => {
    const player = createNeoClipPlayer(rigWithSpine(), { jab: clipNamed('jab') });
    const kin = strikeKinematics(createCombatState());
    expect(player.update('fly_fast', kin, 0, 1 / 60)).toBe(false);
  });

  it('stays continuous when a crossfade is interrupted', () => {
    const jab = clipNamed('jab');
    const walk = clipNamed('walk');
    const idle = clipNamed('idle');
    const player = createNeoClipPlayer(rigWithSpine(), { jab, walk, idle });
    const kin = strikeKinematics(createCombatState());
    const weights = () =>
      [walk, jab, idle].map(
        (clip) => player.mixer.existingAction(clip)?.getEffectiveWeight() ?? 0,
      );

    player.update('walk', kin, 1.5, 0.5);
    player.update('jab', kin, 0, 0.04);
    for (const name of ['walk', 'idle'] as const) {
      const before = weights();
      player.update(name, kin, 1.5, 0);
      expect(weights()).toEqual(before);
      player.update(name, kin, 1.5, 0.02);
      expect(weights().reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 6);
    }
  });

  it('reaches combat_idle from movement and flight states', () => {
    const player = createNeoClipPlayer(rigWithSpine(), {
      combat_idle: clipNamed('combat_idle'),
    });
    const kin = strikeKinematics(createCombatState());
    for (const name of ['walk', 'run', 'fly_hover', 'fly_fast'] as const) {
      expect(player.update(name, kin, 4, 1 / 60), name).toBe(true);
    }
  });

  const loadedNeo = (clips: Parameters<typeof createNeoClipPlayer>[1]) =>
    createHumanoidActor({
      materials: createCharacterMaterialLibrary().neo,
      loadedAsset: { role: 'neo', scene: rigWithSpine(), animations: [], clips },
    });
  const spineOf = (actor: ReturnType<typeof loadedNeo>) =>
    actor.root.getObjectByName('mixamorigSpine');

  it('drives a loaded Neo from its clips and drops them on reset', () => {
    const actor = loadedNeo({ idle: clipNamed('idle') });
    for (let i = 0; i < 30; i += 1) actor.update(1 / 60, still);
    expect(spineOf(actor)?.position.y).toBeGreaterThan(0.3);

    actor.reset();
    expect(spineOf(actor)?.position.y).toBe(0);
  });

  it('poses the spine procedurally when no clip covers the state', () => {
    const actor = loadedNeo({ jab: clipNamed('jab') });
    for (let i = 0; i < 30; i += 1) {
      actor.update(1 / 60, { ...still, bulletTimeActive: true, forwardMove: -1 });
    }
    expect(spineOf(actor)?.position.y).toBe(0);
    expect(Math.abs(spineOf(actor)?.rotation.x ?? 0)).toBeGreaterThan(0.2);
  });

  it('applies the procedural body spin only when no clip drives the strike', () => {
    const combat = striking('kick');
    combat.kickVariant = 'roundhouse';
    combat.phaseTime = 0.069;
    const bodyYaw = (actor: ReturnType<typeof loadedNeo>) => {
      actor.update(1 / 60, { ...still, combat });
      return actor.root.children[0]?.rotation.y ?? 0;
    };

    expect(bodyYaw(loadedNeo({ kick_roundhouse: clipNamed('kick') }))).toBeCloseTo(0);
    expect(bodyYaw(loadedNeo({ walk: clipNamed('walk') }))).toBeCloseTo(1.57, 2);
  });
});

describe('civilians', () => {
  const world: World = buildWorld(generateCityLayout(mulberry32(CITY.seed)).boxes, 40);
  const player = new Vector3(0, 0, 0);

  const assertClearOfBuildings = (system: ReturnType<typeof createCivilianSystem>) => {
    let closest = Number.POSITIVE_INFINITY;
    for (const agent of system.agents) {
      for (const box of world.boxes) {
        const dx = Math.max(box.minX - agent.pos.x, 0, agent.pos.x - box.maxX);
        const dz = Math.max(box.minZ - agent.pos.z, 0, agent.pos.z - box.maxZ);
        closest = Math.min(closest, Math.hypot(dx, dz));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(CIVILIAN.radius - 1e-6);
  };

  it('spawns 20 varied civilians and keeps them out of buildings while walking and fleeing', () => {
    const system = createCivilianSystem(world);
    expect(system.agents).toHaveLength(CIVILIAN.count);
    expect(new Set(system.agents.map((a) => a.presetIndex)).size).toBeGreaterThan(1);
    for (const agent of system.agents) {
      expect(agent.height).toBeGreaterThanOrEqual(1.66);
      expect(agent.height).toBeLessThanOrEqual(1.88);
      expect(agent.walkSpeed).toBeGreaterThanOrEqual(CIVILIAN.walkSpeedMin);
      expect(agent.walkSpeed).toBeLessThanOrEqual(CIVILIAN.walkSpeedMax);
    }
    assertClearOfBuildings(system);

    for (let i = 0; i < 600; i += 1) {
      updateCivilians(system, world, player, 1 / 60);
      if (i % 60 === 0) assertClearOfBuildings(system);
    }
    notifyCivilianHazard(system, 'gunfire', new Vector3(0, 0, 0));
    for (let i = 0; i < 600; i += 1) {
      updateCivilians(system, world, player, 1 / 60);
      if (i % 60 === 0) assertClearOfBuildings(system);
    }
    assertClearOfBuildings(system);
  });

  it('pushes a civilian that ends up inside a building back out every step', () => {
    const system = createCivilianSystem(world);
    const agent = system.agents[0];
    const box = world.boxes[0];
    if (!agent || !box) throw new Error('missing fixture');
    const inside = new Vector3((box.minX + box.maxX) / 2, 0, (box.minZ + box.maxZ) / 2);
    agent.pos.copy(inside);

    updateCivilians(system, world, inside, 1 / 60);
    const dx = Math.max(box.minX - agent.pos.x, 0, agent.pos.x - box.maxX);
    const dz = Math.max(box.minZ - agent.pos.z, 0, agent.pos.z - box.maxZ);
    expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(CIVILIAN.radius - 1e-6);
  });

  it('is deterministic for the same seed', () => {
    const a = createCivilianSystem(world, 7);
    const b = createCivilianSystem(world, 7);
    expect(a.agents.map((x) => x.pos.toArray())).toEqual(
      b.agents.map((x) => x.pos.toArray()),
    );
  });

  it('launch makes nearby civilians look up then resume walking; far ones ignore it', () => {
    const system = createCivilianSystem(world);
    const target = system.agents[0];
    expect(target).toBeDefined();
    if (!target) return;

    notifyCivilianHazard(system, 'launch', target.pos.clone());
    expect(target.state).toBe('look_up');

    const before = target.pos.clone();
    updateCivilians(system, world, player, 1);
    expect(target.pos.distanceTo(before)).toBe(0);

    updateCivilians(system, world, player, CIVILIAN.lookUpSec);
    expect(target.state).toBe('walk');

    notifyCivilianHazard(
      system,
      'launch',
      target.pos.clone().add(new Vector3(CIVILIAN.lookUpRadius + 5, 0, 0)),
    );
    expect(target.state).toBe('walk');
  });

  it('gunfire makes nearby civilians flee away from the origin at fleeSpeed', () => {
    const system = createCivilianSystem(world);
    const agent = system.agents[0];
    if (!agent) throw new Error('missing agent');
    const origin = agent.pos.clone().add(new Vector3(3, 0, 3));

    notifyCivilianHazard(system, 'gunfire', origin);
    expect(agent.state).toBe('flee');

    const startDist = agent.pos.distanceTo(origin);
    updateCivilians(system, world, player, 1 / 60);
    expect(agent.vel.length()).toBeCloseTo(CIVILIAN.fleeSpeed, 5);
    for (let i = 0; i < 30; i += 1) updateCivilians(system, world, player, 1 / 60);
    expect(agent.pos.distanceTo(origin)).toBeGreaterThan(startDist);

    updateCivilians(system, world, player, CIVILIAN.fleeSec);
    expect(agent.state).toBe('walk');
  });

  it('claims the nearest unclaimed civilian within range, then skips it, then returns null', () => {
    const system = createCivilianSystem(world);
    const first = system.agents[0];
    if (!first) throw new Error('missing agent');
    const probe = first.pos.clone();

    const claimed = claimNearestCivilian(system, probe, 1);
    expect(claimed?.id).toBe(first.id);
    expect(claimed?.index).toBe(0);
    expect(first.state).toBe('claimed');

    const again = claimNearestCivilian(system, probe, 1);
    expect(again?.id).not.toBe(first.id);

    const before = first.pos.clone();
    updateCivilians(system, world, player, 1);
    expect(first.pos.equals(before)).toBe(true);

    expect(claimNearestCivilian(system, new Vector3(0, 5000, 0), 10)).toBeNull();
  });

  it('releaseCivilian returns a claimed slot to walk outside boxes and far from the player', () => {
    const system = createCivilianSystem(world);
    const first = system.agents[0];
    if (!first) throw new Error('missing agent');
    const claimed = claimNearestCivilian(system, first.pos, 1);
    expect(claimed).not.toBeNull();

    releaseCivilian(system, first.id, world, player);
    expect(first.state).toBe('walk');
    expect(first.pos.distanceTo(player)).toBeGreaterThanOrEqual(CIVILIAN.spawnMinRadius);
    for (const box of world.boxes) {
      const inside =
        first.pos.x >= box.minX &&
        first.pos.x <= box.maxX &&
        first.pos.z >= box.minZ &&
        first.pos.z <= box.maxZ;
      expect(inside).toBe(false);
    }

    const beforeUnknown = system.agents.map((a) => a.state);
    expect(() => releaseCivilian(system, 'missing-id', world, player)).not.toThrow();
    expect(system.agents.map((a) => a.state)).toEqual(beforeUnknown);

    const reclaim = claimNearestCivilian(system, first.pos, 1);
    expect(reclaim?.id).toBe(first.id);
  });

  it('crowd renderer hides claimed civilians and drives actors from agents', () => {
    const system = createCivilianSystem(world);
    const crowd = createCivilianCrowdRenderer(system, createCharacterMaterialLibrary());
    expect(crowd.group.children).toHaveLength(CIVILIAN.count);

    const first = system.agents[0];
    if (!first) throw new Error('missing agent');
    crowd.sync(system, 1 / 60);
    expect(crowd.group.children[0]?.position.toArray()).toEqual(first.pos.toArray());

    claimNearestCivilian(system, first.pos, 0.5);
    crowd.sync(system, 1 / 60);
    expect(crowd.group.children[0]?.visible).toBe(false);
    expect(crowd.group.children[1]?.visible).toBe(true);
  });
});

describe('stunt rig', () => {
  const FRAME = 1 / 60;
  const HIPS_Y = 0.94;

  function rig() {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo, hasCoatTails: true });
    const model = actor.root.children[0]?.children[0];
    const hips = model?.children.find((c) => c instanceof Group && c.position.y > 0.5);
    if (!model || !hips) throw new Error('rig has no hips');
    const stunt = createStuntState();
    const hipPos = new Vector3();

    function frame(): void {
      if (stunt.kind !== null) stunt.time += FRAME;
      actor.update(FRAME, {
        pos: new Vector3(),
        yaw: 0,
        pitch: 0,
        horizontalSpeed: 0,
        verticalVel: 0,
        mode: 'ground',
        stunt,
      });
      actor.root.updateWorldMatrix(true, true);
    }

    return {
      actor,
      model,
      stunt,
      frame,
      start(kind: StuntKind) {
        startStunt(stunt, kind, 0, -1, 1, 16);
      },
      runTo(progress: number) {
        while (stuntProgress(stunt) < progress) frame();
      },
      hipHeight: () => hips.getWorldPosition(hipPos).y,
      turn: () => 2 * Math.acos(Math.min(1, Math.abs(model.quaternion.w))),
    };
  }

  function lowestVertex(root: Object3D): number {
    const vertex = new Vector3();
    let lowest = Number.POSITIVE_INFINITY;
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const positions = node.geometry.attributes.position;
      for (let i = 0; i < positions.count; i += 1) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
        lowest = Math.min(lowest, vertex.y);
      }
    });
    return lowest;
  }

  it.each(['sideRoll', 'slide', 'landingRoll', 'sweep'] as const)(
    'keeps the lowest vertex of a %s on the ground',
    (kind) => {
      const r = rig();
      r.frame();
      r.start(kind);
      r.runTo(0.12);
      while (stuntProgress(r.stunt) <= 0.88) {
        expect(Math.abs(lowestVertex(r.model))).toBeLessThanOrEqual(0.03);
        r.frame();
      }
    },
  );

  it('flips about the hips', () => {
    const r = rig();
    r.frame();
    r.start('wallFlip');
    while (stuntProgress(r.stunt) < 1) {
      r.frame();
      expect(Math.abs(r.hipHeight() - HIPS_Y)).toBeLessThan(0.01);
    }
  });

  it('eases upright when a twist is cut short', () => {
    const r = rig();
    r.start('aerialTwist');
    r.runTo(0.5);
    expect(r.turn()).toBeGreaterThan(1);
    endStunt(r.stunt);
    for (let n = 0; n < 30; n += 1) r.frame();
    expect(r.turn()).toBeLessThan(0.02);
  });

  it('never snaps when a twist becomes a landing roll', () => {
    const r = rig();
    r.start('aerialTwist');
    r.runTo(0.72);
    r.start('landingRoll');
    const previous = r.model.quaternion.clone();
    for (let n = 0; n < 36; n += 1) {
      r.frame();
      expect(previous.angleTo(r.model.quaternion)).toBeLessThanOrEqual(0.5);
      previous.copy(r.model.quaternion);
    }
  });

  it('lifts the hips smoothly when a slide becomes a twist', () => {
    const r = rig();
    r.start('slide');
    r.runTo(0.7);
    r.start('aerialTwist');
    let previous = r.hipHeight();
    for (let n = 0; n < 20; n += 1) {
      r.frame();
      expect(Math.abs(r.hipHeight() - previous)).toBeLessThanOrEqual(0.4);
      previous = r.hipHeight();
      if (n >= 9) expect(Math.abs(previous - HIPS_Y)).toBeLessThan(0.02);
    }
  });

  it('never moves the model of an actor without stunts', () => {
    const r = rig();
    for (let n = 0; n < 10; n += 1) r.frame();
    expect(r.turn()).toBe(0);
    expect(r.model.position.toArray()).toEqual([0, 0, 0]);
  });
});

describe('courier outfit', () => {
  it('fits the mesh budget and wears no coat cloth', () => {
    const library = createCharacterMaterialLibrary();
    const kade = createHumanoidActor({
      materials: library.kade,
      outfit: 'courier',
      strikeTrail: true,
    });
    const count = countMeshesAndTris(kade.root);
    expect(count.tris).toBeLessThanOrEqual(TRIANGLE_BUDGET);
    expect(count.meshes).toBeLessThanOrEqual(NEO_MESH_BASELINE + MESH_HEADROOM);
    expect(kade.coat).toBeNull();
  });
});

describe('humanoid actor reset', () => {
  it('drops the flight lean', () => {
    const library = createCharacterMaterialLibrary();
    const actor = createHumanoidActor({ materials: library.neo });
    const input: HumanoidPoseInput = {
      pos: new Vector3(),
      yaw: 0,
      pitch: 0,
      horizontalSpeed: 40,
      verticalVel: 0,
      mode: 'flying',
    };
    for (let n = 0; n < 60; n += 1) actor.update(1 / 60, input);
    expect(Math.abs(actor.root.children[0]?.rotation.x ?? 0)).toBeGreaterThan(1);
    actor.reset();
    actor.update(1 / 60, { ...input, horizontalSpeed: 0, mode: 'ground' });
    expect(actor.root.children[0]?.rotation.x).toBeCloseTo(0);
  });
});
