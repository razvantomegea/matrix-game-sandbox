export interface FixedLoop {
  advance(realDt: number): number;
  readonly alpha: number;
}

const EPSILON = 1e-12;

export function createLoop(
  stepFn: (dt: number) => void,
  fixedDt: number,
  maxFrame: number,
): FixedLoop {
  let acc = 0;

  return {
    advance(realDt: number): number {
      const clamped = Math.min(Math.max(0, realDt), maxFrame);
      acc += clamped;
      let steps = 0;
      while (acc + EPSILON >= fixedDt) {
        acc = Math.max(0, acc - fixedDt);
        stepFn(fixedDt);
        steps += 1;
      }
      return steps;
    },
    get alpha(): number {
      return acc / fixedDt;
    },
  };
}
