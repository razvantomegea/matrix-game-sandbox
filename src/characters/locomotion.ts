import { MathUtils } from 'three';

export interface StrideState {
  phase: number;
}

export const LEG_LEN = 0.94;

export function cadence(v: number): number {
  return MathUtils.clamp(1.8 + 0.3 * v, 1.8, 5.0);
}

export function dutyFactor(v: number): number {
  return MathUtils.clamp(0.62 - 0.05 * (v - 1.5), 0.19, 0.62);
}

export function advanceStride(s: StrideState, v: number, dt: number): void {
  s.phase = (s.phase + Math.PI * cadence(v) * dt) % (Math.PI * 2);
}

export function legAngles(
  phase: number,
  v: number,
  legLen: number = LEG_LEN,
): { thigh: number; knee: number } {
  const duty = dutyFactor(v);
  const cad = cadence(v);
  const stanceSpan = Math.PI * 2 * duty;
  const S = (v * duty) / cad;
  const halfCycle = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  if (halfCycle < stanceSpan) {
    const u = stanceSpan > 1e-9 ? halfCycle / stanceSpan : 0;
    const z = MathUtils.lerp(S, -S, u);
    const thigh = Math.asin(MathUtils.clamp(z / legLen, -0.95, 0.95));
    return { thigh, knee: 0 };
  }

  const swingSpan = Math.PI * 2 - stanceSpan;
  const u = swingSpan > 1e-9 ? (halfCycle - stanceSpan) / swingSpan : 0;
  const z = MathUtils.lerp(-S, S, easeInOut(u));
  const thigh = Math.asin(MathUtils.clamp(z / legLen, -0.95, 0.95));
  const knee = -(0.35 + 0.05 * v) * Math.sin(Math.PI * u);
  return { thigh, knee };
}

function easeInOut(u: number): number {
  const t = MathUtils.clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}
