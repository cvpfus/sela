import { MetricType, ValidationCode } from '@smartspectra/node-sdk/renderer';

/**
 * Minimal metric bundle — pulse + breathing rate + talking only.
 * Omits chest waveform, landmarks, expressions, HRV, EDA, and micromotion.
 */
export const SELA_REQUESTED_METRICS: readonly number[] = [
  MetricType.PULSE_RATE,
  MetricType.BREATHING_RATE,
  MetricType.TALKING,
] as const;

export const PULSE_WARMUP_SECONDS = 12;
export const BREATHING_WARMUP_SECONDS = 30;
export const BASELINE_TARGET_SECONDS = 50;

export function isValidationAcceptable(code: number | null | undefined): boolean {
  return code === ValidationCode.kOk;
}

export interface MeasurementLike {
  value?: number | null;
  stable?: boolean | null;
}

export interface DetectionLike {
  detected?: boolean | null;
  stable?: boolean | null;
}

function finitePositive(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/** Keep only stable scalar measurements when validation is kOk. */
export function acceptStableMeasurement(
  m: MeasurementLike | null | undefined,
  validationOk: boolean,
): number | null {
  if (!validationOk || !m || m.value == null) return null;
  if (m.stable !== true) return null;
  const v = m.value;
  if (!finitePositive(v)) return null;
  return v;
}

export function acceptStableChestValue(
  m: MeasurementLike | null | undefined,
  validationOk: boolean,
): number | null {
  if (!validationOk || !m || m.value == null) return null;
  if (m.stable !== true) return null;
  const v = m.value;
  if (!Number.isFinite(v)) return null;
  return v;
}

export function lastArrayValue<T>(arr: T[] | null | undefined): T | null {
  if (!arr || arr.length === 0) return null;
  return arr[arr.length - 1] ?? null;
}

/**
 * Talking latch: once speaking is detected, pause breathing eval until a stable not-detected sample.
 */
export function updateTalkingLatch(
  previous: boolean,
  talking: DetectionLike | null | undefined,
  validationOk: boolean,
): boolean {
  if (!validationOk || !talking) return previous;
  if (talking.detected === true) return true;
  if (talking.stable === true && talking.detected === false) return false;
  return previous;
}

/** Breathing rate evaluation must pause while the user is speaking. */
export function shouldPauseBreathingEvaluation(talking: boolean): boolean {
  return talking;
}

export function validationLabel(code: number): string {
  const labels: Record<number, string> = {
    [ValidationCode.kOk]: 'Looking good',
    [ValidationCode.kNoFaceFound]: 'Face not visible',
    [ValidationCode.kMultipleFacesFound]: 'Only one person in frame',
    [ValidationCode.kFaceNotCentered]: 'Center your face',
    [ValidationCode.kTooDark]: 'More light on your face',
    [ValidationCode.kTooBright]: 'Softer lighting helps',
    [ValidationCode.kChestNotVisible]: 'Chest in frame helps breathing',
    [ValidationCode.kCameraTuning]: 'Camera adjusting…',
    [ValidationCode.kFrameRateTooLow]: 'Frame rate is low',
    [ValidationCode.kExcessiveMotion]: 'Try staying a little stiller',
    [ValidationCode.kFaceTooClose]: 'Sit a bit farther back',
    [ValidationCode.kFaceTooFar]: 'Move a little closer',
    [ValidationCode.kFaceTooHigh]: 'Lower your face in the frame',
    [ValidationCode.kFaceTooLow]: 'Raise your face in the frame',
    [ValidationCode.kFaceNotForward]: 'Face the camera gently',
  };
  return labels[code] ?? 'Checking setup';
}