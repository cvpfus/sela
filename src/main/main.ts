/**
 * Sela — Electron main process.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import { SmartSpectraSDK, MetricType } from '@smartspectra/node-sdk';
import { bindSmartSpectraIpc } from '@smartspectra/node-sdk/main';
import { SELA_REQUESTED_METRICS } from '../shared/metrics.js';
import { LocalDataStore } from './storage.js';
import {
  createTrustedSenderGuard,
  parseApiKey,
  parseBaseline,
  parsePartialSettings,
  parseSessionSummary,
} from './ipc-validate.js';

loadEnv({ path: path.join(app.getAppPath(), '.env') });

if (app.isPackaged && !process.env.SMARTSPECTRA_CAPI_PATH) {
  const LIB: Record<string, string> = {
    darwin: 'libsmartspectra_capi.dylib',
    win32: 'smartspectra_capi.dll',
    linux: 'libsmartspectra_capi.so',
  };
  const lib = LIB[process.platform];
  if (lib) {
    process.env.SMARTSPECTRA_CAPI_PATH = path.join(process.resourcesPath, 'smartspectra', lib);
  }
}

const envApiKey = process.env.SMARTSPECTRA_API_KEY?.trim() || '';

let store: LocalDataStore;
let mainWindow: BrowserWindow | null = null;
let assertTrusted: ReturnType<typeof createTrustedSenderGuard> = () => {};
/** In-memory only — per app launch / explicit user consent for this session. */
let sessionCameraConsent = false;

function effectiveApiKey(): string {
  if (envApiKey) return envApiKey;
  return store.loadApiKey() ?? '';
}

function registerIpc(): void {
  ipcMain.handle('sela:get-bootstrap', (event) => {
    assertTrusted(event);
    return {
      settings: store.loadSettings(),
      baseline: store.loadBaseline(),
      hasEnvApiKey: Boolean(envApiKey),
      hasStoredApiKey: Boolean(envApiKey || store.loadApiKey()),
      writeGeneration: store.getDeletionGeneration(),
    };
  });

  ipcMain.handle('sela:set-session-consent', (event, granted: unknown) => {
    assertTrusted(event);
    sessionCameraConsent = Boolean(granted);
    return sessionCameraConsent;
  });

  ipcMain.handle('sela:get-session-consent', (event) => {
    assertTrusted(event);
    return sessionCameraConsent;
  });

  ipcMain.handle('sela:resolve-api-key', (event) => {
    assertTrusted(event);
    if (!sessionCameraConsent && !envApiKey) {
      return { apiKey: '', source: 'none' as const };
    }
    const key = effectiveApiKey();
    return { apiKey: key, source: envApiKey ? ('env' as const) : ('stored' as const) };
  });

  ipcMain.handle('sela:save-api-key', (event, raw: unknown, writeGen: unknown) => {
    assertTrusted(event);
    if (envApiKey) return false;
    const key = parseApiKey(raw);
    const gen = Number(writeGen);
    if (!Number.isFinite(gen)) throw new Error('Invalid write generation.');
    store.saveApiKey(key, gen);
    return true;
  });

  ipcMain.handle('sela:save-settings', (event, raw: unknown, writeGen: unknown) => {
    assertTrusted(event);
    const partial = parsePartialSettings(raw);
    const gen = Number(writeGen);
    if (!Number.isFinite(gen)) throw new Error('Invalid write generation.');
    const current = store.loadSettings();
    const next = { ...current, ...partial };
    store.saveSettings(next, gen);
    return next;
  });

  ipcMain.handle('sela:save-baseline', (event, raw: unknown, writeGen: unknown) => {
    assertTrusted(event);
    const baseline = parseBaseline(raw);
    const gen = Number(writeGen);
    if (!Number.isFinite(gen)) throw new Error('Invalid write generation.');
    store.saveBaseline(baseline, gen);
    return baseline;
  });

  ipcMain.handle('sela:append-session', (event, raw: unknown, writeGen: unknown) => {
    assertTrusted(event);
    const summary = parseSessionSummary(raw);
    const gen = Number(writeGen);
    if (!Number.isFinite(gen)) throw new Error('Invalid write generation.');
    store.appendSession(summary, gen);
    return true;
  });

  ipcMain.handle('sela:load-sessions', (event) => {
    assertTrusted(event);
    return store.loadSessions();
  });

  ipcMain.handle('sela:update-session-reflection', (event, id: unknown, reflection: unknown, writeGen: unknown) => {
    assertTrusted(event);
    if (typeof id !== 'string' || id.length > 128) throw new Error('Invalid session id.');
    if (typeof reflection !== 'string' || reflection.length > 4000) throw new Error('Invalid reflection.');
    const gen = Number(writeGen);
    if (!Number.isFinite(gen)) throw new Error('Invalid write generation.');
    return store.updateSessionReflection(id, reflection, gen);
  });

  ipcMain.handle('sela:delete-all-data', (event) => {
    assertTrusted(event);
    sessionCameraConsent = false;
    return store.deleteAllLocalData();
  });

  ipcMain.handle('sela:get-write-generation', (event) => {
    assertTrusted(event);
    return store.getDeletionGeneration();
  });

  ipcMain.handle('sela:check-device-readiness', async (event, raw: unknown) => {
    assertTrusted(event);
    const apiKey = parseApiKey(raw);
    const probe = new SmartSpectraSDK({
      apiKey,
      requestedMetrics: [...SELA_REQUESTED_METRICS],
      enableTelemetry: false,
    });
    try {
      const result = await probe.checkDeviceReadiness();
      return { verdict: result.verdict, detail: result };
    } finally {
      await probe.destroy();
    }
  });

  ipcMain.handle('sela:open-external', async (event, raw: unknown) => {
    assertTrusted(event);
    if (typeof raw !== 'string') throw new Error('Invalid URL.');
    const url = raw.trim();
    if (!url.startsWith('https://physiology.presagetech.com/')) {
      throw new Error('URL not allowlisted.');
    }
    await shell.openExternal(url);
    return true;
  });
}

function cameraPermissionOk(): boolean {
  return sessionCameraConsent || Boolean(envApiKey);
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    useContentSize: true,
    minWidth: 720,
    minHeight: 560,
    backgroundColor: '#F2F0E5',
    title: 'Sela',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow = win;
  assertTrusted = createTrustedSenderGuard(win.webContents);

  bindSmartSpectraIpc(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://physiology.presagetech.com/')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  void win
    .loadFile(path.join(__dirname, '../renderer/index.html'))
    .catch((err) => console.error('[sela] loadFile failed', err));
  return win;
}

app.whenReady().then(() => {
  store = new LocalDataStore(path.join(app.getPath('userData'), 'sela-data'));
  registerIpc();

  const cameraPermissionHandler = (
    _wc: Electron.WebContents,
    permission: string,
    callback: (granted: boolean) => void,
    details: Electron.PermissionRequest | Electron.MediaAccessPermissionRequest,
  ) => {
    const url =
      ('requestingUrl' in details && details.requestingUrl) ||
      (_wc && _wc.getURL()) ||
      '';
    const mediaTypes =
      'mediaTypes' in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    const cameraOnly = mediaTypes.length === 1 && mediaTypes[0] === 'video';
    const allowed =
      permission === 'media' &&
      cameraOnly &&
      url.startsWith('file://') &&
      cameraPermissionOk();
    callback(allowed);
  };

  session.defaultSession.setPermissionRequestHandler(cameraPermissionHandler);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    if (permission === 'media') return cameraPermissionOk();
    return false;
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});