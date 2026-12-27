import { describe, expect, it } from 'vitest';
import {
  parseApiKey,
  parseBaseline,
  parsePartialSettings,
  parseSessionSummary,
} from '../src/main/ipc-validate.js';

describe('IPC payload validation', () => {
  it('rejects invalid settings', () => {
    expect(() => parsePartialSettings(null)).toThrow();
    expect(() => parsePartialSettings({ pace: 'fast' })).toThrow();
    expect(parsePartialSettings({ pace: 'steady', readAloud: true }).pace).toBe('steady');
  });

  it('validates baseline numbers', () => {
    expect(() =>
      parseBaseline({ pulseRateBpm: -1, breathingRateBrpm: 14, capturedAt: 'x', sampleCount: {} }),
    ).toThrow();
    const b = parseBaseline({
      pulseRateBpm: 70,
      breathingRateBrpm: 14,
      capturedAt: new Date().toISOString(),
      sampleCount: { pulse: 3, breathing: 3 },
    });
    expect(b.pulseRateBpm).toBe(70);
  });

  it('validates session summary', () => {
    const s = parseSessionSummary({
      id: 'abc',
      startedAt: '',
      endedAt: '',
      questionSetId: 'introduction',
      questionsAnswered: 1,
      pauseOffersShown: 0,
      breaksTaken: 0,
      paceUsed: 'unhurried',
      usedSimulatedSignals: false,
      notes: 'ok',
    });
    expect(s.questionSetId).toBe('introduction');
  });

  it('validates api key length', () => {
    expect(() => parseApiKey('short')).toThrow();
    expect(parseApiKey('12345678')).toBe('12345678');
  });
});