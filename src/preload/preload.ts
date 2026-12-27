/**
 * Sela preload: SmartSpectra bridge (official) + app IPC.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';

const ATTACH_CHANNEL = 'smartspectra:attach';

let port: MessagePort | null = null;
let messageListener: ((data: unknown) => void) | null = null;

const onPortMessage = (event: MessageEvent): void => {
  if (messageListener) messageListener(event.data);
};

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
      apiKey: string;
      hasEnvApiKey: boolean;
    }>,
  saveSettings: (partial: Partial<AppSettings>) =>
    ipcRenderer.invoke('sela:save-settings', partial) as Promise<AppSettings>,
  saveBaseline: (baseline: PersonalBaseline) =>
    ipcRenderer.invoke('sela:save-baseline', baseline) as Promise<PersonalBaseline>,
  appendSession: (summary: SessionSummary) =>
    ipcRenderer.invoke('sela:append-session', summary) as Promise<boolean>,
  loadSessions: () => ipcRenderer.invoke('sela:load-sessions') as Promise<SessionSummary[]>,
  deleteAllLocalData: () => ipcRenderer.invoke('sela:delete-all-data') as Promise<boolean>,
  checkDeviceReadiness: (apiKey: string) =>
    ipcRenderer.invoke('sela:check-device-readiness', apiKey) as Promise<{
      verdict: string;
    }>,
});