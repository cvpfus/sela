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
        baseline: PersonalBaseline | null;
        hasEnvApiKey: boolean;
        hasStoredApiKey: boolean;
        writeGeneration: number;
      }>;
      setSessionConsent(granted: boolean): Promise<boolean>;
      getSessionConsent(): Promise<boolean>;
      resolveApiKey(): Promise<{ apiKey: string; source: string }>;
      saveApiKey(key: string, writeGen: number): Promise<boolean>;
      saveSettings(partial: Partial<AppSettings>, writeGen: number): Promise<AppSettings>;
      saveBaseline(baseline: PersonalBaseline, writeGen: number): Promise<PersonalBaseline>;
      appendSession(summary: SessionSummary, writeGen: number): Promise<boolean>;
      loadSessions(): Promise<SessionSummary[]>;
      updateSessionReflection(id: string, reflection: string, writeGen: number): Promise<boolean>;
      deleteAllLocalData(): Promise<number>;
      getWriteGeneration(): Promise<number>;
      checkDeviceReadiness(apiKey: string): Promise<{ verdict: string }>;
      openExternal(url: string): Promise<boolean>;
    };
  }
}

export {};