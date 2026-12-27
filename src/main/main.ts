/**
 * Sela — Electron main process.
 * SmartSpectra native IPC (official pattern), local JSON storage, settings.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { app, BrowserWindow, ipcMain, session } from 'electron';
import { SmartSpectraSDK, MetricType } from '@smartspectra/node-sdk';
import { bindSmartSpectraIpc } from '@smartspectra/node-sdk/main';
import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';
import { DEFAULT_PACE } from '../shared/adaptive.js';
import { LocalDataStore } from './storage.js';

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

function defaultSettings(): AppSettings {
  return {
    apiKeyFromEnv: Boolean(envApiKey),
    apiKeyStored: null,
    consentGranted: false,
    simulatedSignals: false,
    readAloud: false,
    pace: DEFAULT_PACE,
    baseline: null,
  };
}

let store: LocalDataStore;

function effectiveApiKey(settings: AppSettings): string {
  if (envApiKey) return envApiKey;
  return settings.apiKeyStored?.trim() ?? '';
}

function registerIpc(): void {
  ipcMain.handle('sela:get-bootstrap', () => {
    const settings = store.loadSettings(defaultSettings());
    const baseline = store.loadBaseline();
    if (baseline) settings.baseline = baseline;
    return {
      settings,
      apiKey: effectiveApiKey(settings),
      hasEnvApiKey: Boolean(envApiKey),
    };
  });

  ipcMain.handle('sela:save-settings', (_e, partial: Partial<AppSettings>) => {
    const current = store.loadSettings(defaultSettings());
    const next = { ...current, ...partial };
    store.saveSettings(next);
    return next;
  });

  ipcMain.handle('sela:save-baseline', (_e, baseline: PersonalBaseline) => {
    store.saveBaseline(baseline);
    const settings = store.loadSettings(defaultSettings());
    settings.baseline = baseline;
    store.saveSettings(settings);
    return baseline;
  });

  ipcMain.handle('sela:append-session', (_e, summary: SessionSummary) => {
    store.appendSession(summary);
    return true;
  });

  ipcMain.handle('sela:load-sessions', () => store.loadSessions());

  ipcMain.handle('sela:delete-all-data', () => {
    store.deleteAllLocalData();
    return true;
  });

  ipcMain.handle('sela:check-device-readiness', async (_e, apiKey: string) => {
    const requested = [
      MetricType.CHEST_BREATHING,
      MetricType.BREATHING_RATE,
      MetricType.PULSE_RATE,
      MetricType.TALKING,
    ];
    const probe = new SmartSpectraSDK({
      apiKey,
      requestedMetrics: requested,
      enableTelemetry: false,
    });
    try {
      const result = await probe.checkDeviceReadiness();
      return { verdict: result.verdict, detail: result };
    } finally {
      probe.destroy();
    }
  });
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
    },
  });

  bindSmartSpectraIpc(win);

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}

app.whenReady().then(() => {
  store = new LocalDataStore(path.join(app.getPath('userData'), 'sela-data'));
  registerIpc();

  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    const mediaTypes =
      details && 'mediaTypes' in details && Array.isArray(details.mediaTypes)
        ? details.mediaTypes
        : [];
    const cameraOnly = mediaTypes.length === 1 && mediaTypes[0] === 'video';
    callback(permission === 'media' && cameraOnly && url.startsWith('file://'));
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});