import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';

declare global {
  interface Window {
    __smartspectraBridge: {
      diagnostics: boolean;
      attach(): void;
      postMessage(message: unknown): void;
      onMessage(callback: (data: unknown) => void): void;
      close(): void;
    };
    sela: {
      getBootstrap(): Promise<{
        settings: AppSettings;
        apiKey: string;
        hasEnvApiKey: boolean;
      }>;
      saveSettings(partial: Partial<AppSettings>): Promise<AppSettings>;
      saveBaseline(baseline: PersonalBaseline): Promise<PersonalBaseline>;
      appendSession(summary: SessionSummary): Promise<boolean>;
      loadSessions(): Promise<SessionSummary[]>;
      deleteAllLocalData(): Promise<boolean>;
      checkDeviceReadiness(apiKey: string): Promise<{ verdict: string }>;
    };
  }
}

export {};