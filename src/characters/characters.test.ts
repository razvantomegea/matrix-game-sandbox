import {
  type AnimationClip,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { generateCityLayout, mulberry32 } from '../city-layout';
import { buildWorld, type World } from '../collision';
import { createCombatState } from '../combat';
import { CITY, CIVILIAN } from '../config';
import {
  cloneLoadedCharacter,
  hasCharacterModel,
  loadCharacterAssets,
  parseAvailableCharacterModels,
  resolveMixamoBoneMap,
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
  createCoatPhysicsState,
  createHumanoidActor,
  type HumanoidPoseInput,
  stepCoatPhysics,
} from './human-rig';
import { createCharacterMaterialLibrary } from './materials';

function namedBone(name: string, parent: Object3D): Object3D {
  const bone = new Object3D();
  bone.name = name;
  parent.add(bone);
  return bone;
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

describe('character materials', () => {
  it('gives skin sheen, clearcoat glasses, and an explicit boosted glasses envMap', () => {
    const library = createCharacterMaterialLibrary();
    expect(library.neo.skin.sheen).toBe(0.35);
    expect(library.neo.skin.roughness).toBe(0.58);
    expect(library.neo.glasses.clearcoat).toBe(1);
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

    const envMap = new Texture();
    library.setEnvironment(envMap, 1);
    expect(library.agent.glasses.envMap).toBe(envMap);
  });
});

describe('stepCoatPhysics', () => {
  const settle = (input: Parameters<typeof stepCoatPhysics>[1]) => {
    const coat = createCoatPhysicsState();
    for (let i = 0; i < 240; i += 1) {
      stepCoatPhysics(coat, input, 1 / 60);
      for (const pitch of coat.panelPitch) {
        expect(pitch).toBeGreaterThanOrEqual(0.04);
        expect(pitch).toBeLessThanOrEqual(1.38);
      }
    }
    return coat;
  };
  const rest = {
    horizontalSpeed: 0,
    verticalVel: 0,
    angularImpulse: 0,
    flying: false,
    kicking: false,
  };

  it('lifts with speed and falling and stays within the anti-inversion bounds', () => {
    const idle = settle(rest);
    const run = settle({ ...rest, horizontalSpeed: 16 });
    const fall = settle({ ...rest, verticalVel: -25 });
    const jump = settle({ ...rest, verticalVel: 16 });

    expect(run.backPitch).toBeGreaterThan(idle.backPitch);
    expect(fall.backPitch).toBeGreaterThan(idle.backPitch);
    expect(jump.backPitch).toBeLessThanOrEqual(idle.backPitch);
  });

  it('clamps at the upper bound under every impulse at once', () => {
    const coat = settle({
      horizontalSpeed: 220,
      verticalVel: -60,
      angularImpulse: 40,
      flying: true,
      kicking: true,
    });
    expect(coat.backPitch).toBeLessThanOrEqual(1.38);
    expect(coat.sideSplay).toBeLessThanOrEqual(0.9);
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
