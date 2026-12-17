import type { Vector3 } from 'three';
import type { MeleeTarget } from '../combat';
import { AGENT } from '../config';

const BEHIND_DOT = -0.3;

export interface FlankArcs {
  reset(): void;
  /** Calls `onArc(agentPos)` for each Agent flanking Neo, at most once per throttle window. */
  update(dt: number, targets: MeleeTarget[], neoPos: Vector3, neoYaw: number): void;
}

export function createFlankArcs(onArc: (source: Vector3) => void): FlankArcs {
  const timers = new Map<string, number>();

  return {
    reset() {
      timers.clear();
    },
    update(dt, targets, neoPos, neoYaw) {
      for (const [id, timer] of timers) timers.set(id, Math.max(0, timer - dt));
      const fwdX = -Math.sin(neoYaw);
      const fwdZ = -Math.cos(neoYaw);
      for (const target of targets) {
        if ((timers.get(target.id) ?? 0) > 0) continue;
        const dx = target.pos.x - neoPos.x;
        const dz = target.pos.z - neoPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > AGENT.threatFlankDist || dist < 1e-3) continue;
        if ((fwdX * dx + fwdZ * dz) / dist < BEHIND_DOT) {
          onArc(target.pos);
          timers.set(target.id, AGENT.threatArcThrottleSec);
        }
      }
    },
  };
}
