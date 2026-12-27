import { describe, expect, it } from 'vitest';
import { SELA_LIVE_VIDEO_CONSTRAINTS } from '../src/shared/camera-constraints.js';

describe('SELA_LIVE_VIDEO_CONSTRAINTS', () => {
  it('targets 640×480 at 30 fps with a 25 fps floor', () => {
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.width).toMatchObject({ ideal: 640 });
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.height).toMatchObject({ ideal: 480 });
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.frameRate).toMatchObject({ ideal: 30, min: 25 });
  });
});