const WINDOW_SEC = 60;
const REFRESH_SEC = 1;

interface FrameSample {
  atSec: number;
  dt: number;
}

export interface FrameStatsReport {
  medianFps: number;
  clockSec: number;
  sampleCount: number;
}

export interface FrameStats {
  reset(): void;
  /** Records one real frame; returns a report once per `REFRESH_SEC`, else `null`. */
  record(rawDt: number): FrameStatsReport | null;
}

export function createFrameStats(): FrameStats {
  const samples: FrameSample[] = [];
  let clockSec = 0;
  let refreshAccSec = 0;

  return {
    reset() {
      samples.length = 0;
      clockSec = 0;
      refreshAccSec = 0;
    },
    record(rawDt) {
      if (rawDt <= 0) return null;
      clockSec += rawDt;
      refreshAccSec += rawDt;
      samples.push({ atSec: clockSec, dt: rawDt });
      const cutoff = clockSec - WINDOW_SEC;
      while (samples[0] && samples[0].atSec < cutoff) {
        samples.shift();
      }
      if (refreshAccSec < REFRESH_SEC) return null;
      refreshAccSec = 0;
      const sorted = samples.map((s) => s.dt).sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 === 1
          ? (sorted[mid] ?? rawDt)
          : ((sorted[mid - 1] ?? rawDt) + (sorted[mid] ?? rawDt)) / 2;
      return { medianFps: 1 / median, clockSec, sampleCount: samples.length };
    },
  };
}
