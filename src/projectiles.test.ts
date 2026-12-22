import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildWorld } from './collision';
import { createCombatState, evaluateIncomingHit } from './combat';
import { COMBAT, PROJECTILE } from './config';
import {
  activeProjectileCount,
  canStopBullets,
  createProjectileSystem,
  frozenProjectileCount,
  spawnProjectile,
  updateProjectiles,
} from './projectiles';

describe('projectile pool, collisions, and parry dispatch', () => {
  it('caps the pool at PROJECTILE.maxCount and recycles the oldest slot on overflow', () => {
    const sys = createProjectileSystem();
    expect(sys.slots).toHaveLength(PROJECTILE.maxCount);

    for (let i = 0; i < PROJECTILE.maxCount + 10; i += 1) {
      spawnProjectile(sys, new Vector3(i, 2, -10), new Vector3(0, 0, -1));
      updateProjectiles(sys, {
        worldDt: 0.01,
        realDt: 0.01,
        world: buildWorld([], 40),
        playerPos: new Vector3(0, 0, 50),
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
      });
    }

    expect(sys.slots).toHaveLength(PROJECTILE.maxCount);
    expect(activeProjectileCount(sys)).toBe(PROJECTILE.maxCount);
    const xs = sys.slots.map((s) => Math.round(s.origin.x)).sort((a, b) => a - b);
    expect(xs[0]).toBe(10);
    expect(xs[xs.length - 1]).toBe(PROJECTILE.maxCount + 9);
  });

  it('kills flying projectiles on building AABB or street impact', () => {
    const sys = createProjectileSystem();
    const world = buildWorld([{ minX: -2, maxX: 2, minZ: -5, maxZ: -3, height: 10 }], 40);

    const wallImpacts: Vector3[] = [];
    spawnProjectile(sys, new Vector3(0, 1.5, -8), new Vector3(0, 0, 1));
    spawnProjectile(sys, new Vector3(10, 1.0, -8), new Vector3(0, -1, 0));

    for (let i = 0; i < 20; i += 1) {
      updateProjectiles(sys, {
        worldDt: 0.02,
        realDt: 0.02,
        world,
        playerPos: new Vector3(0, 0, 20),
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
        onWorldImpact: (pos) => wallImpacts.push(pos.clone()),
      });
    }

    expect(activeProjectileCount(sys)).toBe(0);
    expect(wallImpacts).toHaveLength(2);
  });

  it('dispatches incoming bullet hits through evaluateIncomingHit for parry and damage', () => {
    const sys = createProjectileSystem();
    const world = buildWorld([], 40);
    const combat = createCombatState();
    combat.guarding = true;
    combat.parryTimer = 0.15;

    let parriedCount = 0;
    spawnProjectile(sys, new Vector3(0, 1.4, -4), new Vector3(0, 0, 1));

    for (let i = 0; i < 20; i += 1) {
      updateProjectiles(sys, {
        worldDt: 0.01,
        realDt: 0.01,
        world,
        playerPos: new Vector3(0, 0, 0),
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
        onPlayerHit: (hit) => {
          const res = evaluateIncomingHit(combat, hit, new Vector3(0, 0, -1));
          if (res.outcome === 'parried') {
            parriedCount += 1;
          }
        },
      });
    }

    expect(parriedCount).toBe(1);
    expect(combat.health).toBe(1);
    expect(activeProjectileCount(sys)).toBe(0);
  });

  it('freezes forward-cone bullets only during Bullet Time, jitters them, and drops them under gravity on release', () => {
    expect(canStopBullets(true, false)).toBe(false);
    expect(canStopBullets(false, true)).toBe(false);
    expect(canStopBullets(true, true)).toBe(true);

    const sys = createProjectileSystem();
    const world = buildWorld([], 40);
    const inCone = spawnProjectile(sys, new Vector3(0, 1.5, -6), new Vector3(0, 0, 1));
    const behindCone = spawnProjectile(sys, new Vector3(0, 1.5, 6), new Vector3(0, 0, 1));

    updateProjectiles(sys, {
      worldDt: 0.01,
      realDt: 0.01,
      world,
      playerPos: new Vector3(0, 0, 0),
      playerForward: new Vector3(0, 0, -1),
      freezeActive: canStopBullets(true, false),
    });
    expect(inCone.state).toBe('flying');

    updateProjectiles(sys, {
      worldDt: 0.01,
      realDt: 0.02,
      world,
      playerPos: new Vector3(0, 0, 0),
      playerForward: new Vector3(0, 0, -1),
      freezeActive: canStopBullets(true, true),
    });
    expect(inCone.state).toBe('frozen');
    expect(behindCone.state).toBe('flying');
    expect(frozenProjectileCount(sys)).toBe(1);

    const frozenAnchorZ = inCone.anchorPos.z;
    updateProjectiles(sys, {
      worldDt: 0.01,
      realDt: 0.03,
      world,
      playerPos: new Vector3(0, 0, 0),
      playerForward: new Vector3(0, 0, -1),
      freezeActive: true,
    });
    expect(inCone.state).toBe('frozen');
    expect(Math.abs(inCone.pos.z - frozenAnchorZ)).toBeLessThanOrEqual(
      PROJECTILE.freezeJitter + 1e-5,
    );
    expect(inCone.pos.distanceTo(inCone.anchorPos)).toBeGreaterThan(0);

    let droppedBatch = 0;
    updateProjectiles(sys, {
      worldDt: 0.02,
      realDt: 0.02,
      world,
      playerPos: new Vector3(0, 0, 0),
      playerForward: new Vector3(0, 0, -1),
      freezeActive: canStopBullets(true, false),
      onDropFrozen: (count) => {
        droppedBatch = count;
      },
    });
    expect(droppedBatch).toBe(1);
    expect(inCone.state).toBe('falling');
    expect(inCone.vel.y).toBeLessThan(0);

    for (let i = 0; i < 60; i += 1) {
      updateProjectiles(sys, {
        worldDt: 0.02,
        realDt: 0.02,
        world,
        playerPos: new Vector3(0, 0, 0),
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
      });
    }
    expect(inCone.state).toBe('dead');
  });

  it('reports per-slot damage on player hit and defaults to COMBAT.bulletDamage', () => {
    const world = buildWorld([], 40);
    const playerPos = new Vector3(0, 0, 0);
    const hits: number[] = [];

    const custom = createProjectileSystem();
    spawnProjectile(
      custom,
      new Vector3(0, 1.4, -2),
      new Vector3(0, 0, 1),
      PROJECTILE.speed,
      0.14,
    );
    for (let i = 0; i < 30; i += 1) {
      updateProjectiles(custom, {
        worldDt: 0.02,
        realDt: 0.02,
        world,
        playerPos,
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
        onPlayerHit: (hit) => {
          hits.push(hit.damage);
        },
      });
    }
    expect(hits).toEqual([0.14]);

    const defaults = createProjectileSystem();
    const slot = spawnProjectile(defaults, new Vector3(0, 1.4, -2), new Vector3(0, 0, 1));
    expect(slot.damage).toBe(COMBAT.bulletDamage);
    hits.length = 0;
    for (let i = 0; i < 30; i += 1) {
      updateProjectiles(defaults, {
        worldDt: 0.02,
        realDt: 0.02,
        world,
        playerPos,
        playerForward: new Vector3(0, 0, -1),
        freezeActive: false,
        onPlayerHit: (hit) => {
          hits.push(hit.damage);
        },
      });
    }
    expect(hits).toEqual([COMBAT.bulletDamage]);
  });
});

describe('player hit height', () => {
  function hits(bulletY: number, playerHeight?: number): number {
    const sys = createProjectileSystem();
    const world = buildWorld([], 40);
    let count = 0;
    spawnProjectile(sys, new Vector3(0, bulletY, -4), new Vector3(0, 0, 1));
    for (let i = 0; i < 20; i += 1) {
      updateProjectiles(sys, {
        worldDt: 0.01,
        realDt: 0.01,
        world,
        playerPos: new Vector3(),
        playerForward: new Vector3(0, 0, -1),
        playerHeight,
        freezeActive: false,
        onPlayerHit: () => {
          count += 1;
        },
      });
    }
    return count;
  }

  it('lets a chest-high bullet pass over a low profile', () => {
    expect(hits(1.3)).toBe(1);
    expect(hits(1.3, 0.8)).toBe(0);
    expect(hits(0.5, 0.8)).toBe(1);
  });

  function hitInOneStep(
    from: Vector3,
    to: Vector3,
    playerHeight: number,
  ): Vector3 | null {
    const sys = createProjectileSystem();
    const path = to.clone().sub(from);
    let hit: Vector3 | null = null;
    spawnProjectile(sys, from, path, path.length());
    updateProjectiles(sys, {
      worldDt: 1,
      realDt: 1,
      world: buildWorld([], 40),
      playerPos: new Vector3(),
      playerForward: new Vector3(0, 0, -1),
      playerHeight,
      freezeActive: false,
      onPlayerHit: (_hit, pos) => {
        hit = pos;
      },
    });
    return hit;
  }

  it.each([
    ['descending past the centre', [0, 2, -1], [0, 0.4, 0.6], 0.8, [0, 0.8, 0.2]],
    ['ascending before the centre', [0, 0.2, -1], [0, 2.2, 1], 0.8, [0, 0.75, -0.45]],
    ['falling vertically', [0.2, 2.5, 0], [0.2, 0.5, 0], 1.85, [0.2, 1.85, 0]],
    ['level through the body', [0, 1, -2], [0, 1, 2], 1.85, [0, 1, -0.45]],
    ['starting inside the body', [0, 1, 0], [0, 1, 2], 1.85, [0, 1, 0]],
  ])(
    'hits at the first point inside the body when %s',
    (_name, from, to, height, expected) => {
      const hit = hitInOneStep(new Vector3(...from), new Vector3(...to), height);
      expect(hit?.distanceTo(new Vector3(...expected))).toBeCloseTo(0, 5);
    },
  );

  it.each([
    ['level above a lowered body', [0, 1, -2], [0, 1, 2]],
    ['descending only after leaving the radius', [0, 2, -1], [0, 0.6, 1.2]],
    ['stopping short of the body', [0, 0.5, -2], [0, 0.5, -0.6]],
    ['falling vertically beside the body', [0.6, 2.5, 0], [0.6, 0.5, 0]],
  ])('misses when %s', (_name, from, to) => {
    expect(hitInOneStep(new Vector3(...from), new Vector3(...to), 0.8)).toBeNull();
  });
});
