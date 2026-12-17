import { describe, expect, it } from 'vitest';
import { createFrameStats, type FrameStatsReport } from './frame-stats';

describe('createFrameStats', () => {
  it('reports the median FPS about once per second of real time', () => {
    const stats = createFrameStats();
    const reports: FrameStatsReport[] = [];
    for (let i = 0; i < 125; i += 1) {
      const report = stats.record(1 / 60);
      if (report) reports.push(report);
    }
    expect(reports).toHaveLength(2);
    for (const report of reports) {
      expect(report.medianFps).toBeCloseTo(60, 5);
    }
  });

  it('ignores non-positive frames and forgets samples on reset', () => {
    const stats = createFrameStats();
    expect(stats.record(0)).toBeNull();
    expect(stats.record(1)?.medianFps).toBe(1);
    stats.reset();
    expect(stats.record(0.5)).toBeNull();
    expect(stats.record(0.5)?.sampleCount).toBe(2);
  });
});
