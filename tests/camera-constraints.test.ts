import { describe, expect, it } from 'vitest';
import { SELA_LIVE_VIDEO_CONSTRAINTS } from '../src/shared/camera-constraints.js';

describe('SELA_LIVE_VIDEO_CONSTRAINTS', () => {
  it('targets 424×240 at 30 fps without browser rescaling', () => {
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.width).toMatchObject({ ideal: 424, max: 640 });
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.height).toMatchObject({ ideal: 240, max: 360 });
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.frameRate).toMatchObject({ ideal: 30, max: 30 });
    expect(SELA_LIVE_VIDEO_CONSTRAINTS.resizeMode).toBe('none');
  });
});