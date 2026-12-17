import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { MeleeTarget } from '../combat';
import { AGENT } from '../config';
import { createFlankArcs } from './threat-arcs';

function target(id: string, x: number, z: number): MeleeTarget {
  return { id, pos: new Vector3(x, 0, z), radius: AGENT.radius, height: AGENT.height };
}

describe('createFlankArcs', () => {
  const neo = new Vector3(0, 0, 0);

  it('fires for a nearby Agent behind Neo, throttled per Agent', () => {
    const sources: Vector3[] = [];
    const arcs = createFlankArcs((s) => sources.push(s));
    // yaw 0 faces -Z, so +Z is behind.
    const behind = [target('a', 0, 5)];
    arcs.update(0.016, behind, neo, 0);
    expect(sources).toHaveLength(1);
    arcs.update(0.5, behind, neo, 0);
    expect(sources).toHaveLength(1);
    arcs.update(AGENT.threatArcThrottleSec, behind, neo, 0);
    expect(sources).toHaveLength(2);
  });

  it('ignores Agents in front, beyond the flank distance, or after reset throttle clears', () => {
    const sources: Vector3[] = [];
    const arcs = createFlankArcs((s) => sources.push(s));
    arcs.update(0.016, [target('front', 0, -5)], neo, 0);
    arcs.update(0.016, [target('far', 0, AGENT.threatFlankDist + 1)], neo, 0);
    expect(sources).toHaveLength(0);

    const behind = [target('a', 0, 5)];
    arcs.update(0.016, behind, neo, 0);
    arcs.reset();
    arcs.update(0.016, behind, neo, 0);
    expect(sources).toHaveLength(2);
  });
});
