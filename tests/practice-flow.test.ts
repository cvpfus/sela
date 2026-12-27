import { describe, expect, it } from 'vitest';
import { baselineReady, createBaselineAccumulator, recordBaselineSample } from '../src/shared/baseline.js';
import { BASELINE_TARGET_SECONDS } from '../src/shared/metrics.js';

describe('practice session edge cases', () => {
  it('baselineReady respects wall-clock elapsed', () => {
    let acc = createBaselineAccumulator();
    for (let i = 0; i < BASELINE_TARGET_SECONDS * 2; i++) {
      acc = recordBaselineSample(acc, 70, 14, 0.5);
    }
    expect(baselineReady(acc, 30)).toBe(false);
    expect(baselineReady(acc, BASELINE_TARGET_SECONDS)).toBe(true);
  });
});