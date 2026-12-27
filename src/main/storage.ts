import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, PersonalBaseline, SessionSummary } from '../shared/types.js';

const SETTINGS_FILE = 'settings.json';
const BASELINE_FILE = 'baseline.json';
const SESSIONS_FILE = 'sessions.json';

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export class LocalDataStore {
  constructor(private readonly rootDir: string) {}

  private pathFor(name: string): string {
    return path.join(this.rootDir, name);
  }

  loadSettings(defaults: AppSettings): AppSettings {
    return readJson(this.pathFor(SETTINGS_FILE), defaults);
  }

  saveSettings(settings: AppSettings): void {
    writeJson(this.pathFor(SETTINGS_FILE), settings);
  }

  loadBaseline(): PersonalBaseline | null {
    return readJson<PersonalBaseline | null>(this.pathFor(BASELINE_FILE), null);
  }

  saveBaseline(baseline: PersonalBaseline): void {
    writeJson(this.pathFor(BASELINE_FILE), baseline);
  }

  loadSessions(): SessionSummary[] {
    return readJson<SessionSummary[]>(this.pathFor(SESSIONS_FILE), []);
  }

  appendSession(summary: SessionSummary): void {
    const sessions = this.loadSessions();
    sessions.push(summary);
    writeJson(this.pathFor(SESSIONS_FILE), sessions);
  }

  deleteAllLocalData(): void {
    for (const file of [SETTINGS_FILE, BASELINE_FILE, SESSIONS_FILE]) {
      const p = this.pathFor(file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}