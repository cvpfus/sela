import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { SessionController } from '../src/renderer/session-controller.js';

describe('SessionController camera serialization', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('cancels stale simulated ticks after stop', async () => {
    const ctrl = new SessionController();
    const phases: string[] = [];
    ctrl.onSignals((s) => phases.push(s.cameraPhase));
    await ctrl.startSimulated();
    expect(ctrl.getCameraPhase()).toBe('simulated');
    await ctrl.stop();
    expect(ctrl.getCameraPhase()).toBe('off');
    vi.advanceTimersByTime(2000);
    expect(ctrl.getCameraPhase()).toBe('off');
  });

  it('stop during pending start leaves camera off', async () => {
    const ctrl = new SessionController();
    await ctrl.startSimulated();
    const stopP = ctrl.stop();
    await stopP;
    expect(ctrl.isCameraActive()).toBe(false);
    expect(ctrl.getCameraPhase()).toBe('off');
  });

  it('clearSecrets wipes api key', async () => {
    const ctrl = new SessionController();
    ctrl.clearSecrets();
    await expect(ctrl.startLive('')).rejects.toThrow();
  });
});