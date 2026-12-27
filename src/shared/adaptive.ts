import type { Pace, PersonalBaseline } from './types.js';

export const DEFAULT_PACE: Pace = 'unhurried';

const PACE_DELAYS_MS: Record<Pace, number> = {
  unhurried: 12000,
  steady: 8000,
  standard: 5000,
};

const LOAD_EXTRA_DELAY_MS = 6000;

/** Modest offset above personal baseline (design constant — not clinical). */
export const PULSE_LOAD_RATIO = 1.08;
export const BREATHING_LOAD_RATIO = 1.1;

export interface LoadInput {
  pulseBpm: number | null;
  breathingBrpm: number | null;
  baseline: PersonalBaseline | null;
  talking: boolean;
  validationOk: boolean;
}

export function physiologicalLoadElevated(input: LoadInput): boolean {
  const { pulseBpm, breathingBrpm, baseline, talking, validationOk } = input;
  if (!validationOk || !baseline || talking) return false;
  const pulseHigh =
    pulseBpm != null && pulseBpm > baseline.pulseRateBpm * PULSE_LOAD_RATIO;
  const breathHigh =
    breathingBrpm != null && breathingBrpm > baseline.breathingRateBrpm * BREATHING_LOAD_RATIO;
  return pulseHigh || breathHigh;
}

export function nextQuestionDelayMs(pace: Pace, loadElevated: boolean, manualExtraThinking: boolean): number {
  let delay = PACE_DELAYS_MS[pace];
  if (loadElevated) delay += LOAD_EXTRA_DELAY_MS;
  if (manualExtraThinking) delay += 8000;
  return delay;
}

export type AdaptiveUiState = 'calm' | 'pause-offered' | 'break';

export function mergeAdaptiveState(
  manualPause: boolean,
  manualBreak: boolean,
  loadElevated: boolean,
): AdaptiveUiState {
  if (manualBreak) return 'break';
  if (manualPause || loadElevated) return 'pause-offered';
  return 'calm';
}