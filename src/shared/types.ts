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
}

export interface AppSettings {
  apiKeyFromEnv: boolean;
  apiKeyStored: string | null;
  consentGranted: boolean;
  simulatedSignals: boolean;
  readAloud: boolean;
  pace: Pace;
  baseline: PersonalBaseline | null;
}

export interface StableReading {
  value: number;
  stable: boolean;
  validationOk: boolean;
}