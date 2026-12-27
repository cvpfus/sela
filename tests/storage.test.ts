import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalDataStore } from '../src/main/storage.js';
import { DEFAULT_PACE } from '../src/shared/adaptive.js';

describe('1-click local data deletion', () => {
  it('removes all persisted json files', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sela-test-'));
    const store = new LocalDataStore(root);
    store.saveSettings({
      apiKeyFromEnv: false,
      apiKeyStored: 'secret',
      consentGranted: true,
      simulatedSignals: false,
      readAloud: false,
      pace: DEFAULT_PACE,
      baseline: null,
    });
    store.saveBaseline({
      pulseRateBpm: 70,
      breathingRateBrpm: 14,
      capturedAt: new Date().toISOString(),
      sampleCount: { pulse: 5, breathing: 5 },
    });
    store.appendSession({
      id: '1',
      startedAt: '',
      endedAt: '',
      questionSetId: 'introduction',
      questionsAnswered: 1,
      pauseOffersShown: 0,
      breaksTaken: 0,
      paceUsed: 'steady',
      usedSimulatedSignals: false,
      notes: '',
    });

    expect(fs.existsSync(path.join(root, 'settings.json'))).toBe(true);
    store.deleteAllLocalData();
    expect(fs.existsSync(path.join(root, 'settings.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'baseline.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'sessions.json'))).toBe(false);
  });
});