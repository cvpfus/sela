import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { SdkThroughputMeter } from '../src/renderer/sdk-throughput-meter.js';

describe('SdkThroughputMeter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts delivered frames over one second', () => {
    let t = 0;
    const meter = new SdkThroughputMeter(() => t);
    for (let i = 0; i < 26; i += 1) {
      meter.recordFrameDelivered(true);
      t += 40;
    }
    expect(meter.getDeliveryFps()).toBeGreaterThanOrEqual(25);
  });
});