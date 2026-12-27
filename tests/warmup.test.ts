import { describe, expect, it } from 'vitest';
import { warmupFromElapsed, warmupUserMessage } from '../src/shared/warmup.js';

describe('warm-up honesty', () => {
  it('marks pulse ready after 12s', () => {
    expect(warmupFromElapsed(5).pulseReady).toBe(false);
    expect(warmupFromElapsed(13).pulseReady).toBe(true);
  });

  it('marks breathing ready after 30s', () => {
    expect(warmupFromElapsed(20).breathingReady).toBe(false);
    expect(warmupFromElapsed(31).breathingReady).toBe(true);
  });

  it('explains warm-up in user message', () => {
    expect(warmupUserMessage(warmupFromElapsed(2))).toMatch(/12/);
    expect(warmupUserMessage(warmupFromElapsed(15))).toMatch(/30/);
  });
});