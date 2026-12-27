import { BREATHING_WARMUP_SECONDS, PULSE_WARMUP_SECONDS } from './metrics.js';

export interface WarmupState {
  sessionElapsedSeconds: number;
  pulseReady: boolean;
  breathingReady: boolean;
}

export function warmupFromElapsed(sessionElapsedSeconds: number): WarmupState {
  return {
    sessionElapsedSeconds,
    pulseReady: sessionElapsedSeconds >= PULSE_WARMUP_SECONDS,
    breathingReady: sessionElapsedSeconds >= BREATHING_WARMUP_SECONDS,
  };
}

export function warmupUserMessage(state: WarmupState): string {
  if (!state.pulseReady) {
    return `Pulse signal warming up (about ${PULSE_WARMUP_SECONDS}s) — sit comfortably and stay still.`;
  }
  if (!state.breathingReady) {
    return `Breathing signal warming up (about ${BREATHING_WARMUP_SECONDS}s) — chest visible, quiet breath.`;
  }
  return 'Signals ready when readings are stable.';
}