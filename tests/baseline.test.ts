import { describe, expect, it } from 'vitest';
import {
  baselineReady,
  computeBaselineFromAccumulator,
  createBaselineAccumulator,
  recordBaselineSample,
} from '../src/shared/baseline.js';
import { BASELINE_TARGET_SECONDS } from '../src/shared/metrics.js';

describe('baseline calculation', () => {
  it('averages stable samples after enough time', () => {
    let acc = createBaselineAccumulator();
    for (let i = 0; i < BASELINE_TARGET_SECONDS * 2; i++) {
      acc = recordBaselineSample(acc, 70 + (i % 3), 14, 0.5);
    }
    const result = computeBaselineFromAccumulator(acc);
    expect(result).not.toBeNull();
    expect(result!.pulseRateBpm).toBeGreaterThan(69);
    expect(result!.breathingRateBrpm).toBe(14);
    expect(baselineReady(acc, BASELINE_TARGET_SECONDS)).toBe(true);
  });

  it('returns null with too few samples', () => {
    const acc = recordBaselineSample(createBaselineAccumulator(), 70, 14, 1);
    expect(computeBaselineFromAccumulator(acc)).toBeNull();
  });
});