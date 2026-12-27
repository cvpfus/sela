import { describe, expect, it } from 'vitest';
import { ValidationCode } from '@smartspectra/node-sdk/renderer';
import {
  acceptStableChestValue,
  acceptStableMeasurement,
  isValidationAcceptable,
  shouldPauseBreathingEvaluation,
  SELA_REQUESTED_METRICS,
  updateTalkingLatch,
} from '../src/shared/metrics.js';
import { MetricType } from '@smartspectra/node-sdk/renderer';

describe('SELA_REQUESTED_METRICS', () => {
  it('requests only allowed signals', () => {
    expect(SELA_REQUESTED_METRICS).toEqual([
      MetricType.CHEST_BREATHING,
      MetricType.BREATHING_RATE,
      MetricType.PULSE_RATE,
      MetricType.TALKING,
    ]);
  });
});

describe('signal filtering', () => {
  it('discards unstable readings', () => {
    expect(acceptStableMeasurement({ value: 72, stable: false }, true)).toBeNull();
    expect(acceptStableMeasurement({ value: 72, stable: true }, true)).toBe(72);
  });

  it('rejects non-finite or non-positive values', () => {
    expect(acceptStableMeasurement({ value: NaN, stable: true }, true)).toBeNull();
    expect(acceptStableMeasurement({ value: 0, stable: true }, true)).toBeNull();
    expect(acceptStableMeasurement({ value: -1, stable: true }, true)).toBeNull();
  });

  it('discards when validation fails', () => {
    expect(acceptStableMeasurement({ value: 72, stable: true }, false)).toBeNull();
  });

  it('accepts only kOk', () => {
    expect(isValidationAcceptable(ValidationCode.kOk)).toBe(true);
    expect(isValidationAcceptable(ValidationCode.kCameraTuning)).toBe(false);
    expect(isValidationAcceptable(null)).toBe(false);
  });

  it('filters chest with stability and finite check', () => {
    expect(acceptStableChestValue({ value: 0.5, stable: true }, true)).toBe(0.5);
    expect(acceptStableChestValue({ value: NaN, stable: true }, true)).toBeNull();
    expect(acceptStableChestValue({ value: 1, stable: false }, true)).toBeNull();
  });
});

describe('talking latch', () => {
  it('pauses breathing evaluation when talking', () => {
    expect(shouldPauseBreathingEvaluation(true)).toBe(true);
  });

  it('latches on detected speaking', () => {
    expect(updateTalkingLatch(false, { detected: true, stable: false }, true)).toBe(true);
    expect(updateTalkingLatch(true, undefined, true)).toBe(true);
    expect(updateTalkingLatch(true, { detected: false, stable: true }, true)).toBe(false);
  });
});