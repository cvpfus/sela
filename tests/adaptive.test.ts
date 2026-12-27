import { describe, expect, it } from 'vitest';
import {
  mergeAdaptiveState,
  nextQuestionDelayMs,
  physiologicalLoadElevated,
} from '../src/shared/adaptive.js';
import type { PersonalBaseline } from '../src/shared/types.js';

const baseline: PersonalBaseline = {
  pulseRateBpm: 70,
  breathingRateBrpm: 14,
  capturedAt: new Date().toISOString(),
  sampleCount: { pulse: 10, breathing: 10 },
};

describe('adaptive pacing', () => {
  it('detects load above personal baseline', () => {
    expect(
      physiologicalLoadElevated({
        pulseBpm: 76,
        breathingBrpm: 14,
        baseline,
        talking: false,
        validationOk: true,
      }),
    ).toBe(true);
    expect(
      physiologicalLoadElevated({
        pulseBpm: 71,
        breathingBrpm: 14,
        baseline,
        talking: false,
        validationOk: true,
      }),
    ).toBe(false);
  });

  it('ignores load while talking', () => {
    expect(
      physiologicalLoadElevated({
        pulseBpm: 90,
        breathingBrpm: 20,
        baseline,
        talking: true,
        validationOk: true,
      }),
    ).toBe(false);
  });

  it('slows delay when load elevated', () => {
    const calm = nextQuestionDelayMs('steady', false, false);
    const loaded = nextQuestionDelayMs('steady', true, false);
    expect(loaded).toBeGreaterThan(calm);
  });

  it('manual pause overrides merge state', () => {
    expect(mergeAdaptiveState(true, false, false)).toBe('pause-offered');
    expect(mergeAdaptiveState(false, true, true)).toBe('break');
  });
});