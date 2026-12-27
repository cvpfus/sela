import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';
import { DEFAULT_PACE } from '../shared/adaptive.js';

const SETTINGS_FILE = 'settings.json';
const BASELINE_FILE = 'baseline.json';
const SESSIONS_FILE = 'sessions.json';
const SECRETS_FILE = 'secrets.json';
const QUARANTINE_DIR = 'quarantine';

function secureMode(target: string, mode: number): void {
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(target, mode);
  } catch {
    /* best effort */
  }
}

function readJsonFile<T>(filePath: string): { ok: true; value: T } | { ok: false; error: unknown } {
  try {
    if (!fs.existsSync(filePath)) return { ok: false, error: new Error('missing') };
    const raw = fs.readFileSync(filePath, 'utf8');
    return { ok: true, value: JSON.parse(raw) as T };
  } catch (error) {
    return { ok: false, error };
  }
}

function quarantineCorrupt(filePath: string, rootDir: string): void {
  const qDir = path.join(rootDir, QUARANTINE_DIR);
  secureMode(qDir, 0o700);
  const base = path.basename(filePath);
  const dest = path.join(qDir, `${base}.${Date.now()}.corrupt`);
  try {
    fs.renameSync(filePath, dest);
  } catch {
    try {
      fs.unlinkSync(filePath);
    } catch {
      /* ignore */
    }
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  secureMode(dir, 0o700);
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    /* ignore */
  }
}

export class LocalDataStore {
  private deletionGeneration = 0;

  constructor(private readonly rootDir: string) {
    secureMode(this.rootDir, 0o700);
  }

  getDeletionGeneration(): number {
    return this.deletionGeneration;
  }

  bumpDeletionGeneration(): number {
    this.deletionGeneration += 1;
    return this.deletionGeneration;
  }

  private assertWritable(expectedGen: number): void {
    if (expectedGen !== this.deletionGeneration) {
      throw new Error('Storage write blocked: data was deleted.');
    }
  }

  private pathFor(name: string): string {
    return path.join(this.rootDir, name);
  }

  defaultSettings(): AppSettings {
    return {
      readAloud: false,
      pace: DEFAULT_PACE,
      preferSimulatedSignals: false,
      preferDarkTheme: false,
      preferReducedMotion: false,
      preferLowCpuPreview: false,
    };
  }

  loadSettings(): AppSettings {
    const p = this.pathFor(SETTINGS_FILE);
    const parsed = readJsonFile<AppSettings>(p);
    if (!parsed.ok) {
      if (parsed.error instanceof Error && parsed.error.message !== 'missing') {
        quarantineCorrupt(p, this.rootDir);
      }
      return this.defaultSettings();
    }
    return { ...this.defaultSettings(), ...parsed.value };
  }

  saveSettings(settings: AppSettings, writeGen: number): void {
    this.assertWritable(writeGen);
    atomicWriteJson(this.pathFor(SETTINGS_FILE), settings);
  }

  loadBaseline(): PersonalBaseline | null {
    const p = this.pathFor(BASELINE_FILE);
    const parsed = readJsonFile<PersonalBaseline>(p);
    if (!parsed.ok) {
      if (parsed.error instanceof Error && parsed.error.message !== 'missing') {
        quarantineCorrupt(p, this.rootDir);
      }
      return null;
    }
    return parsed.value;
  }

  saveBaseline(baseline: PersonalBaseline, writeGen: number): void {
    this.assertWritable(writeGen);
    atomicWriteJson(this.pathFor(BASELINE_FILE), baseline);
  }

  loadSessions(): SessionSummary[] {
    const p = this.pathFor(SESSIONS_FILE);
    const parsed = readJsonFile<SessionSummary[]>(p);
    if (!parsed.ok) {
      if (parsed.error instanceof Error && parsed.error.message !== 'missing') {
        quarantineCorrupt(p, this.rootDir);
      }
      return [];
    }
    return Array.isArray(parsed.value) ? parsed.value : [];
  }

  appendSession(summary: SessionSummary, writeGen: number): void {
    this.assertWritable(writeGen);
    const sessions = this.loadSessions();
    sessions.push(summary);
    atomicWriteJson(this.pathFor(SESSIONS_FILE), sessions);
  }

  updateSessionReflection(sessionId: string, reflection: string, writeGen: number): boolean {
    this.assertWritable(writeGen);
    const sessions = this.loadSessions();
    const idx = sessions.findIndex((s) => s.id === sessionId);
    if (idx < 0) return false;
    const trimmed = reflection.trim();
    const next = { ...sessions[idx] };
    if (trimmed) next.reflection = trimmed.slice(0, 4000);
    else delete next.reflection;
    sessions[idx] = next;
    atomicWriteJson(this.pathFor(SESSIONS_FILE), sessions);
    return true;
  }

  saveApiKey(apiKey: string, writeGen: number): void {
    this.assertWritable(writeGen);
    let payload: { apiKeyEnc: string; plainFallback?: boolean };
    if (safeStorage.isEncryptionAvailable()) {
      payload = { apiKeyEnc: safeStorage.encryptString(apiKey).toString('base64') };
    } else {
      payload = { apiKeyEnc: Buffer.from(apiKey, 'utf8').toString('base64'), plainFallback: true };
    }
    atomicWriteJson(this.pathFor(SECRETS_FILE), payload);
  }

  loadApiKey(): string | null {
    const p = this.pathFor(SECRETS_FILE);
    const parsed = readJsonFile<{ apiKeyEnc: string; plainFallback?: boolean }>(p);
    if (!parsed.ok) return null;
    try {
      const buf = Buffer.from(parsed.value.apiKeyEnc, 'base64');
      if (parsed.value.plainFallback || !safeStorage.isEncryptionAvailable()) {
        return buf.toString('utf8');
      }
      return safeStorage.decryptString(buf);
    } catch {
      quarantineCorrupt(p, this.rootDir);
      return null;
    }
  }

  clearApiKey(): void {
    const p = this.pathFor(SECRETS_FILE);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  deleteAllLocalData(): number {
    const gen = this.bumpDeletionGeneration();
    for (const file of [SETTINGS_FILE, BASELINE_FILE, SESSIONS_FILE, SECRETS_FILE]) {
      const p = this.pathFor(file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    return gen;
  }
}