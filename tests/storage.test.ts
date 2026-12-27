import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterEach, vi } from 'vitest';

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString('utf8'),
  },
}));

import { LocalDataStore } from '../src/main/storage.js';

describe('atomic storage and deletion generation', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  function tempStore(): LocalDataStore {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sela-test-'));
    dirs.push(root);
    return new LocalDataStore(root);
  }

  it('blocks writes after delete generation bumps', () => {
    const store = tempStore();
    const gen = store.getDeletionGeneration();
    store.saveSettings(store.defaultSettings(), gen);
    store.deleteAllLocalData();
    expect(() => store.saveSettings(store.defaultSettings(), gen)).toThrow(/deleted/);
  });

  it('quarantines corrupt json instead of silent overwrite', () => {
    const store = tempStore();
    const root = (store as unknown as { rootDir: string }).rootDir;
    const settingsPath = path.join(root, 'settings.json');
    fs.writeFileSync(settingsPath, '{not-json', 'utf8');
    const loaded = store.loadSettings();
    expect(loaded.readAloud).toBe(false);
    expect(fs.existsSync(path.join(root, 'quarantine'))).toBe(true);
  });

  it('updates session reflection in place', () => {
    const store = tempStore();
    const gen = store.getDeletionGeneration();
    store.appendSession(
      {
        id: 'sess-1',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        questionSetId: 'introduction',
        questionsAnswered: 1,
        pauseOffersShown: 0,
        breaksTaken: 0,
        paceUsed: 'unhurried',
        usedSimulatedSignals: true,
        notes: 'ok',
      },
      gen,
    );
    expect(store.updateSessionReflection('sess-1', 'remember this', gen)).toBe(true);
    const sessions = store.loadSessions();
    expect(sessions[0]?.reflection).toBe('remember this');
  });

  it('stores baseline in a single file', () => {
    const store = tempStore();
    const gen = store.getDeletionGeneration();
    store.saveBaseline(
      {
        pulseRateBpm: 70,
        breathingRateBrpm: 14,
        capturedAt: new Date().toISOString(),
        sampleCount: { pulse: 5, breathing: 5 },
      },
      gen,
    );
    expect(store.loadBaseline()?.pulseRateBpm).toBe(70);
  });
});