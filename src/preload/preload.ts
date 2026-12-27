/**
 * Sela preload: SmartSpectra bridge (official) + app IPC.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';

const ATTACH_CHANNEL = 'smartspectra:attach';
const ALLOWED_SDK_KINDS = new Set([
  'attach',
  'configure',
  'start',
  'stop',
  'reset',
  'destroy',
  'frame',
  'checkDeviceReadiness',
]);

let port: MessagePort | null = null;
let messageListener: ((data: unknown) => void) | null = null;

const onPortMessage = (event: MessageEvent): void => {
  if (messageListener) messageListener(event.data);
};

function assertSdkMessage(message: unknown): void {
  if (!message || typeof message !== 'object') throw new Error('Invalid SDK message.');
  const kind = (message as { kind?: string }).kind;
  if (typeof kind !== 'string' || !ALLOWED_SDK_KINDS.has(kind)) {
    throw new Error(`Blocked SDK message kind: ${String(kind)}`);
  }
  if (kind === 'configure' || kind === 'start') {
    const opts = (message as { options?: Record<string, unknown> }).options;
    if (opts && 'enableTelemetry' in opts && opts.enableTelemetry !== false) {
      throw new Error('Telemetry must remain disabled.');
    }
  }
}

contextBridge.exposeInMainWorld('__smartspectraBridge', {
  diagnostics: process.env.SMARTSPECTRA_DIAGNOSTICS === '1',
  attach() {
    if (port) return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = onPortMessage;
    ipcRenderer.postMessage(ATTACH_CHANNEL, null, [channel.port2]);
    port.start();
  },
  postMessage(message: unknown) {
    if (!port) throw new Error('SmartSpectra: postMessage before attach()');
    assertSdkMessage(message);
    port.postMessage(message);
  },
  onMessage(callback: (data: unknown) => void) {
    messageListener = typeof callback === 'function' ? callback : null;
  },
  close() {
    if (port) {
      try {
        port.close();
      } catch {
        /* closed */
      }
      port = null;
    }
    messageListener = null;
  },
});

contextBridge.exposeInMainWorld('sela', {
  getBootstrap: () =>
    ipcRenderer.invoke('sela:get-bootstrap') as Promise<{
      settings: AppSettings;
      baseline: PersonalBaseline | null;
      hasEnvApiKey: boolean;
      hasStoredApiKey: boolean;
      writeGeneration: number;
    }>,
  setSessionConsent: (granted: boolean) =>
    ipcRenderer.invoke('sela:set-session-consent', granted) as Promise<boolean>,
  getSessionConsent: () => ipcRenderer.invoke('sela:get-session-consent') as Promise<boolean>,
  resolveApiKey: () =>
    ipcRenderer.invoke('sela:resolve-api-key') as Promise<{ apiKey: string; source: string }>,
  saveApiKey: (key: string, writeGen: number) =>
    ipcRenderer.invoke('sela:save-api-key', key, writeGen) as Promise<boolean>,
  saveSettings: (partial: Partial<AppSettings>, writeGen: number) =>
    ipcRenderer.invoke('sela:save-settings', partial, writeGen) as Promise<AppSettings>,
  saveBaseline: (baseline: PersonalBaseline, writeGen: number) =>
    ipcRenderer.invoke('sela:save-baseline', baseline, writeGen) as Promise<PersonalBaseline>,
  appendSession: (summary: SessionSummary, writeGen: number) =>
    ipcRenderer.invoke('sela:append-session', summary, writeGen) as Promise<boolean>,
  loadSessions: () => ipcRenderer.invoke('sela:load-sessions') as Promise<SessionSummary[]>,
  updateSessionReflection: (id: string, reflection: string, writeGen: number) =>
    ipcRenderer.invoke('sela:update-session-reflection', id, reflection, writeGen) as Promise<boolean>,
  deleteAllLocalData: () => ipcRenderer.invoke('sela:delete-all-data') as Promise<number>,
  getWriteGeneration: () => ipcRenderer.invoke('sela:get-write-generation') as Promise<number>,
  checkDeviceReadiness: (apiKey: string) =>
    ipcRenderer.invoke('sela:check-device-readiness', apiKey) as Promise<{
      verdict: string;
    }>,
  openExternal: (url: string) => ipcRenderer.invoke('sela:open-external', url) as Promise<boolean>,
});