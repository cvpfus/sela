import type { IpcMainInvokeEvent, WebContents } from 'electron';
import type { AppSettings, Pace, PersonalBaseline, SessionSummary } from '../shared/types.js';
import { QUESTION_SETS } from '../shared/questions.js';

const PACES = new Set<Pace>(['unhurried', 'steady', 'standard']);
const QUESTION_SET_IDS = new Set(Object.keys(QUESTION_SETS));

export function createTrustedSenderGuard(mainContents: WebContents) {
  return function assertTrustedSender(event: IpcMainInvokeEvent): void {
    if (event.sender.id !== mainContents.id) {
      throw new Error('Untrusted IPC sender.');
    }
    const frame = event.senderFrame;
    if (frame && !frame.url.startsWith('file://')) {
      throw new Error('Untrusted IPC frame.');
    }
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parsePartialSettings(raw: unknown): Partial<AppSettings> {
  if (!isRecord(raw)) throw new Error('Invalid settings payload.');
  const out: Partial<AppSettings> = {};
  if ('readAloud' in raw) out.readAloud = Boolean(raw.readAloud);
  if ('pace' in raw) {
    const p = raw.pace;
    if (typeof p !== 'string' || !PACES.has(p as Pace)) throw new Error('Invalid pace.');
    out.pace = p as Pace;
  }
  if ('preferSimulatedSignals' in raw) out.preferSimulatedSignals = Boolean(raw.preferSimulatedSignals);
  if ('preferDarkTheme' in raw) out.preferDarkTheme = Boolean(raw.preferDarkTheme);
  if ('preferReducedMotion' in raw) out.preferReducedMotion = Boolean(raw.preferReducedMotion);
  if ('preferLowCpuPreview' in raw) out.preferLowCpuPreview = Boolean(raw.preferLowCpuPreview);
  return out;
}

export function parseBaseline(raw: unknown): PersonalBaseline {
  if (!isRecord(raw)) throw new Error('Invalid baseline payload.');
  const pulse = raw.pulseRateBpm;
  const breath = raw.breathingRateBrpm;
  if (typeof pulse !== 'number' || !Number.isFinite(pulse) || pulse <= 0) {
    throw new Error('Invalid pulse baseline.');
  }
  if (typeof breath !== 'number' || !Number.isFinite(breath) || breath <= 0) {
    throw new Error('Invalid breathing baseline.');
  }
  const capturedAt = raw.capturedAt;
  if (typeof capturedAt !== 'string' || capturedAt.length > 64) throw new Error('Invalid capturedAt.');
  const sc = raw.sampleCount;
  if (!isRecord(sc)) throw new Error('Invalid sampleCount.');
  return {
    pulseRateBpm: pulse,
    breathingRateBrpm: breath,
    capturedAt,
    sampleCount: {
      pulse: typeof sc.pulse === 'number' ? sc.pulse : 0,
      breathing: typeof sc.breathing === 'number' ? sc.breathing : 0,
    },
  };
}

export function parseSessionSummary(raw: unknown): SessionSummary {
  if (!isRecord(raw)) throw new Error('Invalid session summary.');
  const id = raw.id;
  if (typeof id !== 'string' || id.length > 128) throw new Error('Invalid session id.');
  const questionSetId = raw.questionSetId;
  if (typeof questionSetId !== 'string' || !QUESTION_SET_IDS.has(questionSetId)) {
    throw new Error('Invalid question set id.');
  }
  const paceUsed = raw.paceUsed;
  if (typeof paceUsed !== 'string' || !PACES.has(paceUsed as Pace)) throw new Error('Invalid pace.');
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : '';
  const reflection =
    typeof raw.reflection === 'string' ? raw.reflection.slice(0, 4000) : undefined;
  return {
    id,
    startedAt: String(raw.startedAt ?? ''),
    endedAt: String(raw.endedAt ?? ''),
    questionSetId,
    questionsAnswered: Math.max(0, Math.min(1000, Number(raw.questionsAnswered) || 0)),
    pauseOffersShown: Math.max(0, Math.min(1000, Number(raw.pauseOffersShown) || 0)),
    breaksTaken: Math.max(0, Math.min(1000, Number(raw.breaksTaken) || 0)),
    paceUsed: paceUsed as Pace,
    usedSimulatedSignals: Boolean(raw.usedSimulatedSignals),
    notes,
    reflection,
  };
}

export function parseApiKey(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Invalid API key.');
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 512) throw new Error('Invalid API key length.');
  return trimmed;
}