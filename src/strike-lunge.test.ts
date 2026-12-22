import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildWorld } from './collision';
import type { MeleeTarget } from './combat';
import { LOOP, PLAYER } from './config';
import {
  cancelStrikeLunge,
  createStrikeLunge,
  planStrikeLunge,
  stepStrikeLunge,
} from './strike-lunge';

function targetAt(z: number): MeleeTarget {
  return { id: 'a', pos: new Vector3(0, 0, z), radius: 0.42, height: 1.86 };
}

function jab(targets: MeleeTarget[]) {
  const lunge = createStrikeLunge();
  planStrikeLunge(lunge, {
    pos: new Vector3(),
    yaw: 0,
    attack: 'punch',
    comboStep: 1,
    targets,
  });
  return lunge;
}

describe('strike lunge', () => {
  it('steps toward a target ahead and stops short of it', () => {
    expect(jab([targetAt(-1.9)]).remaining).toBeCloseTo(0.35);
    expect(jab([targetAt(-0.7)]).remaining).toBe(0);
  });

  it('takes a half step with no target in front', () => {
    expect(jab([]).remaining).toBeCloseTo(0.175);
    expect(jab([targetAt(1.9)]).remaining).toBeCloseTo(0.175);
  });

  it('moves exactly the planned distance, then stops', () => {
    const lunge = jab([targetAt(-1.9)]);
    const planned = lunge.remaining;
    const pos = new Vector3();
    const world = buildWorld([], 40);
    for (let n = 0; n < 30; n += 1) {
      stepStrikeLunge(lunge, pos, world, PLAYER.radius, LOOP.fixedDt);
    }
    expect(pos.z).toBeCloseTo(-planned);
    expect(lunge.remaining).toBe(0);
  });

  it('never steps into a wall', () => {
    const wallZ = -(PLAYER.radius + 0.2);
    const world = buildWorld(
      [{ minX: -5, maxX: 5, minZ: -10, maxZ: wallZ, height: 20 }],
      40,
    );
    const lunge = jab([targetAt(-1.9)]);
    const pos = new Vector3();
    for (let n = 0; n < 30; n += 1) {
      stepStrikeLunge(lunge, pos, world, PLAYER.radius, LOOP.fixedDt);
    }
    expect(pos.z).toBeGreaterThanOrEqual(wallZ + PLAYER.radius - 1e-3);
  });

  it('stops when cancelled', () => {
    const lunge = jab([targetAt(-1.9)]);
    cancelStrikeLunge(lunge);
    expect(lunge.remaining).toBe(0);
  });
});
