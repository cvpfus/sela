import { MetricType, ValidationCode } from '@smartspectra/node-sdk/renderer';

/** Explicit SmartSpectra v3.5.0 metrics for Sela — no unavailable or expression metrics. */
export const SELA_REQUESTED_METRICS: readonly number[] = [
  MetricType.CHEST_BREATHING,
  MetricType.BREATHING_RATE,
  MetricType.PULSE_RATE,
  MetricType.TALKING,
] as const;

export const PULSE_WARMUP_SECONDS = 12;
export const BREATHING_WARMUP_SECONDS = 30;
export const BASELINE_TARGET_SECONDS = 50;

/** Validation codes that mean measurement can proceed with guidance. */
const WARN_ONLY_CODES = new Set<number>([
  ValidationCode.kCameraTuning,
]);

export function isValidationAcceptable(code: number): boolean {
  return code === ValidationCode.kOk || WARN_ONLY_CODES.has(code);
}

export interface MeasurementLike {
  value?: number | null;
  stable?: boolean | null;
}

export interface DetectionLike {
  detected?: boolean | null;
  stable?: boolean | null;
}

/** Keep only stable scalar measurements when validation is acceptable. */
export function acceptStableMeasurement(
  m: MeasurementLike | null | undefined,
  validationOk: boolean,
): number | null {
  if (!validationOk || !m || m.value == null) return null;
  if (m.stable !== true) return null;
  return m.value;
}

export function lastArrayValue<T>(arr: T[] | null | undefined): T | null {
  if (!arr || arr.length === 0) return null;
  return arr[arr.length - 1] ?? null;
}

export function isTalkingStable(talking: DetectionLike | null | undefined, validationOk: boolean): boolean {
  if (!validationOk || !talking) return false;
  return talking.stable === true && talking.detected === true;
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