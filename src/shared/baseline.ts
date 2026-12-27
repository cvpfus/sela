import { BASELINE_TARGET_SECONDS } from './metrics.js';

export interface BaselineAccumulator {
  pulseSamples: number[];
  breathingSamples: number[];
  elapsedSeconds: number;
}

export function createBaselineAccumulator(): BaselineAccumulator {
  return { pulseSamples: [], breathingSamples: [], elapsedSeconds: 0 };
}

export function recordBaselineSample(
  acc: BaselineAccumulator,
  pulse: number | null,
  breathing: number | null,
  deltaSeconds: number,
): BaselineAccumulator {
  const next = {
    pulseSamples: [...acc.pulseSamples],
    breathingSamples: [...acc.breathingSamples],
    elapsedSeconds: acc.elapsedSeconds + deltaSeconds,
  };
  if (pulse != null) next.pulseSamples.push(pulse);
  if (breathing != null) next.breathingSamples.push(breathing);
  return next;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export interface BaselineResult {
  pulseRateBpm: number;
  breathingRateBrpm: number;
  sampleCount: { pulse: number; breathing: number };
}

export function computeBaselineFromAccumulator(acc: BaselineAccumulator): BaselineResult | null {
  const pulseRateBpm = mean(acc.pulseSamples);
  const breathingRateBrpm = mean(acc.breathingSamples);
  if (pulseRateBpm == null || breathingRateBrpm == null) return null;
  if (acc.pulseSamples.length < 3 || acc.breathingSamples.length < 3) return null;
  return {
    pulseRateBpm,
    breathingRateBrpm,
    sampleCount: {
      pulse: acc.pulseSamples.length,
      breathing: acc.breathingSamples.length,
    },
  };
}

export function baselineProgress(acc: BaselineAccumulator): number {
  return Math.min(1, acc.elapsedSeconds / BASELINE_TARGET_SECONDS);
}

export function baselineReady(acc: BaselineAccumulator, elapsedSeconds?: number): boolean {
  const elapsed = elapsedSeconds ?? acc.elapsedSeconds;
  return elapsed >= BASELINE_TARGET_SECONDS && computeBaselineFromAccumulator(acc) != null;
}