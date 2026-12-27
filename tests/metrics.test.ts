import { describe, expect, it } from 'vitest';
import { ValidationCode } from '@smartspectra/node-sdk/renderer';
import {
  acceptStableMeasurement,
  isTalkingStable,
  isValidationAcceptable,
  shouldPauseBreathingEvaluation,
  SELA_REQUESTED_METRICS,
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

  it('discards when validation fails', () => {
    expect(acceptStableMeasurement({ value: 72, stable: true }, false)).toBeNull();
  });

  it('accepts warning-only validation codes', () => {
    expect(isValidationAcceptable(ValidationCode.kOk)).toBe(true);
    expect(isValidationAcceptable(ValidationCode.kCameraTuning)).toBe(true);
    expect(isValidationAcceptable(ValidationCode.kTooDark)).toBe(false);
  });
});

describe('talking', () => {
  it('pauses breathing evaluation when talking', () => {
    expect(shouldPauseBreathingEvaluation(true)).toBe(true);
    expect(shouldPauseBreathingEvaluation(false)).toBe(false);
  });

  it('detects stable talking', () => {
    expect(isTalkingStable({ detected: true, stable: true }, true)).toBe(true);
    expect(isTalkingStable({ detected: true, stable: false }, true)).toBe(false);
  });
});