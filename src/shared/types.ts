/** Manual pace — always available, including without camera. */
export type Pace = 'unhurried' | 'steady' | 'standard';

export interface PersonalBaseline {
  pulseRateBpm: number;
  breathingRateBrpm: number;
  capturedAt: string;
  sampleCount: {
    pulse: number;
    breathing: number;
  };
}

export interface SessionSummary {
  id: string;
  startedAt: string;
  endedAt: string;
  questionSetId: string;
  questionsAnswered: number;
  pauseOffersShown: number;
  breaksTaken: number;
  paceUsed: Pace;
  usedSimulatedSignals: boolean;
  notes: string;
  reflection?: string;
}

/** Persisted preferences only — no session consent, no API key, no baseline copy. */
export interface AppSettings {
  readAloud: boolean;
  pace: Pace;
  preferSimulatedSignals: boolean;
  preferDarkTheme: boolean;
  preferReducedMotion: boolean;
  /** When true, do not decode camera into <video> during live capture (saves CPU). */
  preferLowCpuPreview: boolean;
}