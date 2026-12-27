import {
  baselineProgress,
  baselineReady,
  computeBaselineFromAccumulator,
  createBaselineAccumulator,
  recordBaselineSample,
  type BaselineAccumulator,
} from '../shared/baseline.js';
import {
  mergeAdaptiveState,
  nextQuestionDelayMs,
  physiologicalLoadElevated,
} from '../shared/adaptive.js';
import { shouldPauseBreathingEvaluation } from '../shared/metrics.js';
import { warmupFromElapsed, warmupUserMessage } from '../shared/warmup.js';
import { QUESTION_SETS, type QuestionSetId } from '../shared/questions.js';
import { shouldOfferSimulatedMode } from '../shared/simulated.js';
import type { AppSettings, Pace, PersonalBaseline, SessionSummary } from '../shared/types.js';
import { SessionController, type SignalSnapshot } from './session-controller.js';

type View = 'consent' | 'baseline' | 'practice' | 'summary';

const $ = (id: string) => document.getElementById(id)!;

const state = {
  view: 'consent' as View,
  settings: null as AppSettings | null,
  apiKey: '',
  hasEnvApiKey: false,
  controller: new SessionController(),
  baselineAcc: createBaselineAccumulator() as BaselineAccumulator,
  lastSignal: null as SignalSnapshot | null,
  questionSetId: 'introduction' as QuestionSetId,
  questionIndex: 0,
  manualPause: false,
  manualBreak: false,
  manualExtraThinking: false,
  pauseOffersShown: 0,
  breaksTaken: 0,
  sessionId: '',
  sessionStartedAt: '',
  questionsAnswered: 0,
  nextQuestionTimer: null as ReturnType<typeof setTimeout> | null,
};

function toast(message: string): void {
  const region = $('toast-region');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function setCameraStatus(active: boolean, simulated: boolean): void {
  const el = $('camera-status');
  el.innerHTML = active
    ? `<span class="status-dot status-dot--on" aria-hidden="true"></span> Camera on${simulated ? ' (simulated)' : ''}`
    : `<span class="status-dot" aria-hidden="true"></span> Camera off`;
}

function showGlobalBar(show: boolean): void {
  ($('global-bar') as HTMLElement).hidden = !show;
}

function updateBreathingOrb(chestValue: number | null, show: boolean): void {
  const overlay = $('breathing-overlay') as HTMLElement;
  const orb = $('breathing-orb') as HTMLElement;
  if (!show) {
    overlay.hidden = true;
    return;
  }
  overlay.hidden = false;
  if (chestValue != null && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const scale = 0.85 + Math.min(1, Math.abs(chestValue) % 1) * 0.3;
    orb.style.transform = `scale(${scale})`;
  }
}

async function refreshBootstrap(): Promise<void> {
  const boot = await window.sela.getBootstrap();
  state.settings = boot.settings;
  state.apiKey = boot.apiKey;
  state.hasEnvApiKey = boot.hasEnvApiKey;
}

function renderConsent(): void {
  const hasKey = Boolean(state.apiKey);
  const simSuggested = shouldOfferSimulatedMode(hasKey, false);
  $('main').innerHTML = `
    <article class="card">
      <h1>Welcome to Sela</h1>
      <p class="lead">Calm interview practice — at your pace, with no scores and no judgment.</p>
      <h2>Privacy & consent</h2>
      <ul class="checklist">
        <li>Your camera runs <strong>only</strong> while you choose to practice. Sela does not save raw video.</li>
        <li>SmartSpectra SDK telemetry is <strong>off</strong> in Sela.</li>
        <li>Session summaries stay on <strong>this device</strong> until you delete them.</li>
        <li>Sela is not medical care, therapy, or diagnosis — only gentle pacing support.</li>
      </ul>
      <div class="field">
        <label for="api-key">SmartSpectra API key ${state.hasEnvApiKey ? '(loaded from .env)' : '(optional local)'}</label>
        <input type="password" id="api-key" autocomplete="off" placeholder="${state.hasEnvApiKey ? 'Using .env' : 'Paste key — register with PRESAGEDEV26'}" ${state.hasEnvApiKey ? 'disabled' : ''} value="" />
        <p class="muted" style="font-size:var(--text-size-sm);margin-top:0.35rem;">
          Get a key at <a href="https://physiology.presagetech.com/auth/register">physiology.presagetech.com</a> — promo <code>PRESAGEDEV26</code>
        </p>
      </div>
      <div class="toggle-row">
        <input type="checkbox" id="consent-check" />
        <label for="consent-check">I consent to camera use for this session and understand the privacy notes above.</label>
      </div>
      <div class="toggle-row">
        <input type="checkbox" id="sim-toggle" />
        <label for="sim-toggle"><strong>Simulated Signal Mode</strong> — explicit testing only (no live camera). Leave off for real SmartSpectra signals.</label>
      </div>
      ${simSuggested && !hasKey ? '<p class="hint-panel">No API key detected — live camera needs a key, or enable Simulated Signal Mode to explore the UI.</p>' : ''}
      <div class="btn-row">
        <button type="button" class="btn btn-primary" id="btn-continue">Continue</button>
      </div>
    </article>
  `;

  $('btn-continue').addEventListener('click', async () => {
    const consent = ($('consent-check') as HTMLInputElement).checked;
    if (!consent) {
      toast('Please confirm consent to continue.');
      return;
    }
    const sim = ($('sim-toggle') as HTMLInputElement).checked;
    const keyInput = ($('api-key') as HTMLInputElement).value.trim();
    const partial: Partial<AppSettings> = { consentGranted: true, simulatedSignals: sim };
    if (keyInput && !state.hasEnvApiKey) {
      partial.apiKeyStored = keyInput;
      state.apiKey = keyInput;
    }
    state.settings = await window.sela.saveSettings(partial);
    showGlobalBar(true);

    if (!sim && state.apiKey) {
      try {
        const readiness = await window.sela.checkDeviceReadiness(state.apiKey);
        toast(`Device readiness: ${readiness.verdict}`);
      } catch {
        toast('Could not check device readiness — you can still try live mode.');
      }
    }

    if (state.settings.baseline) {
      navigate('practice');
    } else {
      navigate('baseline');
    }
  });
}

async function startCameraForView(): Promise<void> {
  const sim = state.settings?.simulatedSignals;
  try {
    if (sim) {
      await state.controller.startSimulated();
    } else {
      if (!state.apiKey) throw new Error('API key required');
      await state.controller.startLive(state.apiKey);
    }
    setCameraStatus(true, Boolean(sim));
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not start camera.');
    setCameraStatus(false, false);
  }
}

function renderBaseline(): void {
  $('main').innerHTML = `
    <article class="card practice-layout">
      <div>
        <h1>Your calm baseline</h1>
        <p class="muted">Sit comfortably, face the camera, chest visible. About 45–60 seconds of quiet stillness.</p>
        <p id="baseline-hint" class="hint-panel" role="status">Starting…</p>
        <div class="progress" aria-hidden="true"><div class="progress__bar" id="baseline-progress"></div></div>
        <p id="warmup-msg" class="muted"></p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="btn-baseline-done" disabled>Save baseline</button>
          <button type="button" class="btn btn-secondary" id="btn-skip-baseline">Skip for now</button>
        </div>
      </div>
      <div class="video-wrap">
        <video id="camera-preview" autoplay muted playsinline aria-label="Camera preview"></video>
      </div>
    </article>
  `;
  state.baselineAcc = createBaselineAccumulator();
  void startCameraForView();

  $('btn-skip-baseline').addEventListener('click', () => navigate('practice'));
  $('btn-baseline-done').addEventListener('click', async () => {
    const result = computeBaselineFromAccumulator(state.baselineAcc);
    if (!result) return;
    const baseline: PersonalBaseline = {
      ...result,
      capturedAt: new Date().toISOString(),
    };
    await window.sela.saveBaseline(baseline);
    if (state.settings) state.settings.baseline = baseline;
    toast('Baseline saved locally.');
    navigate('practice');
  });
}

function renderPractice(): void {
  const sets = Object.entries(QUESTION_SETS)
    .map(
      ([id, s]) =>
        `<option value="${id}" ${id === state.questionSetId ? 'selected' : ''}>${s.title}</option>`,
    )
    .join('');

  $('main').innerHTML = `
    <article class="card">
      <div class="practice-layout">
        <div>
          <h1>Practice</h1>
          <div class="video-wrap">
            <video id="camera-preview" autoplay muted playsinline aria-label="Camera preview"></video>
            <span id="sim-label" class="sim-badge" hidden>Simulated</span>
          </div>
          <p id="validation-hint" class="hint-panel" role="status">Checking camera…</p>
          <p id="talking-hint" class="muted" hidden>You're speaking — breathing pace pauses until you're quiet.</p>
          <div id="pause-banner" class="pause-banner" hidden>
            <strong>Safe to take a pause</strong>
            <p class="muted" style="margin:0.25rem 0 0">No rush. Extra thinking time is always okay.</p>
          </div>
        </div>
        <aside>
          <div class="field">
            <label for="pace">Pace (always yours to choose)</label>
            <select id="pace">
              <option value="unhurried">Unhurried</option>
              <option value="steady" selected>Steady</option>
              <option value="standard">Standard</option>
            </select>
          </div>
          <div class="field">
            <label for="qset">Question set</label>
            <select id="qset">${sets}</select>
          </div>
          <div class="toggle-row">
            <input type="checkbox" id="read-aloud" />
            <label for="read-aloud">Read questions aloud</label>
          </div>
        </aside>
      </div>
      <p class="question-text" id="question-text"></p>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary" id="btn-pause">Take a pause</button>
        <button type="button" class="btn btn-secondary" id="btn-thinking">More thinking time</button>
        <button type="button" class="btn btn-secondary" id="btn-break">Take a break</button>
        <button type="button" class="btn btn-primary" id="btn-next">I'm ready — next question</button>
        <button type="button" class="btn btn-ghost" id="btn-end">End session</button>
      </div>
    </article>
  `;

  if (state.settings?.pace) {
    ($('pace') as HTMLSelectElement).value = state.settings.pace;
  }
  ($('read-aloud') as HTMLInputElement).checked = state.settings?.readAloud ?? false;

  state.sessionId = crypto.randomUUID();
  state.sessionStartedAt = new Date().toISOString();
  state.questionIndex = 0;
  state.questionsAnswered = 0;
  state.pauseOffersShown = 0;
  state.breaksTaken = 0;
  state.manualPause = false;
  state.manualBreak = false;
  state.manualExtraThinking = false;

  void startCameraForView();
  showQuestion();

  $('pace').addEventListener('change', async () => {
    const pace = ($('pace') as HTMLSelectElement).value as Pace;
    state.settings = await window.sela.saveSettings({ pace });
  });
  $('read-aloud').addEventListener('change', async () => {
    state.settings = await window.sela.saveSettings({
      readAloud: ($('read-aloud') as HTMLInputElement).checked,
    });
  });
  $('qset').addEventListener('change', () => {
    state.questionSetId = ($('qset') as HTMLSelectElement).value as QuestionSetId;
    state.questionIndex = 0;
    showQuestion();
  });
  $('btn-pause').addEventListener('click', () => {
    state.manualPause = true;
    state.pauseOffersShown += 1;
    applyAdaptiveUi();
  });
  $('btn-thinking').addEventListener('click', () => {
    state.manualExtraThinking = true;
    scheduleNextQuestion();
  });
  $('btn-break').addEventListener('click', () => {
    state.manualBreak = true;
    state.breaksTaken += 1;
    applyAdaptiveUi();
  });
  $('btn-next').addEventListener('click', () => advanceQuestion());
  $('btn-end').addEventListener('click', () => void endSession());
}

function showQuestion(): void {
  const set = QUESTION_SETS[state.questionSetId];
  const q = set.questions[state.questionIndex];
  if (!q) {
    void endSession();
    return;
  }
  $('question-text').textContent = q.text;
  if (($('read-aloud') as HTMLInputElement).checked && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(q.text);
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }
  state.manualPause = false;
  state.manualBreak = false;
  scheduleNextQuestion();
}

function scheduleNextQuestion(): void {
  if (state.nextQuestionTimer) clearTimeout(state.nextQuestionTimer);
  const pace = (state.settings?.pace ?? 'steady') as Pace;
  const load = physiologicalLoadElevated({
    pulseBpm: state.lastSignal?.pulseBpm ?? null,
    breathingBrpm: state.lastSignal?.breathingBrpm ?? null,
    baseline: state.settings?.baseline ?? null,
    talking: state.lastSignal?.talking ?? false,
    validationOk: state.lastSignal?.validationOk ?? false,
  });
  const delay = nextQuestionDelayMs(pace, load, state.manualExtraThinking);
  state.manualExtraThinking = false;
  state.nextQuestionTimer = setTimeout(() => {
    /* auto-advance disabled — Sela only slows pacing via delay before user taps next */
  }, delay);
}

function advanceQuestion(): void {
  state.questionsAnswered += 1;
  state.questionIndex += 1;
  const set = QUESTION_SETS[state.questionSetId];
  if (state.questionIndex >= set.questions.length) {
    void endSession();
    return;
  }
  showQuestion();
}

async function endSession(): Promise<void> {
  if (state.nextQuestionTimer) clearTimeout(state.nextQuestionTimer);
  await state.controller.stop();
  setCameraStatus(false, false);
  const summary: SessionSummary = {
    id: state.sessionId,
    startedAt: state.sessionStartedAt,
    endedAt: new Date().toISOString(),
    questionSetId: state.questionSetId,
    questionsAnswered: state.questionsAnswered,
    pauseOffersShown: state.pauseOffersShown,
    breaksTaken: state.breaksTaken,
    paceUsed: state.settings?.pace ?? 'steady',
    usedSimulatedSignals: Boolean(state.settings?.simulatedSignals),
    notes:
      'A quiet wrap-up: you chose your pace. No fluency scores — only what you decided to practice.',
  };
  await window.sela.appendSession(summary);
  navigate('summary', summary);
}

function renderSummary(summary: SessionSummary): void {
  $('main').innerHTML = `
    <article class="card">
      <h1>Session complete</h1>
      <p class="lead">${summary.notes}</p>
      <ul class="checklist">
        <li>Questions you chose to answer: <strong>${summary.questionsAnswered}</strong></li>
        <li>Pace: <strong>${summary.paceUsed}</strong></li>
        <li>Pauses offered: <strong>${summary.pauseOffersShown}</strong></li>
        <li>Breaks taken: <strong>${summary.breaksTaken}</strong></li>
        <li>Stored locally only · Simulated mode: ${summary.usedSimulatedSignals ? 'yes' : 'no'}</li>
      </ul>
      <p class="muted">Ready for another round when you are.</p>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" id="btn-practice-again">Practice again</button>
        <button type="button" class="btn btn-secondary" id="btn-rebaseline">Update baseline</button>
      </div>
    </article>
  `;
  $('btn-practice-again').addEventListener('click', () => navigate('practice'));
  $('btn-rebaseline').addEventListener('click', () => navigate('baseline'));
}

function applyAdaptiveUi(): void {
  const load = physiologicalLoadElevated({
    pulseBpm: state.lastSignal?.pulseBpm ?? null,
    breathingBrpm: state.lastSignal?.breathingBrpm ?? null,
    baseline: state.settings?.baseline ?? null,
    talking: state.lastSignal?.talking ?? false,
    validationOk: state.lastSignal?.validationOk ?? false,
  });
  const ui = mergeAdaptiveState(state.manualPause, state.manualBreak, load);
  const banner = $('pause-banner') as HTMLElement | null;
  if (banner) {
    const show = ui === 'pause-offered' || ui === 'break';
    banner.hidden = !show;
    if (show && load) state.pauseOffersShown += 1;
  }
  updateBreathingOrb(
    state.lastSignal?.chestValue ?? null,
    ui === 'pause-offered' || ui === 'break',
  );
}

function onSignal(snap: SignalSnapshot): void {
  state.lastSignal = snap;
  setCameraStatus(state.controller.isCameraActive(), snap.simulated);

  const simLabel = document.getElementById('sim-label');
  if (simLabel) simLabel.hidden = !snap.simulated;

  if (state.view === 'baseline') {
    const warmup = warmupFromElapsed(snap.sessionElapsedSeconds);
    const warmupEl = document.getElementById('warmup-msg');
    if (warmupEl) warmupEl.textContent = warmupUserMessage(warmup);
    const hint = document.getElementById('baseline-hint');
    if (hint) {
      hint.textContent = snap.validationHint || 'Sit quietly, one face in frame.';
    }
    state.baselineAcc = recordBaselineSample(
      state.baselineAcc,
      snap.pulseBpm,
      shouldPauseBreathingEvaluation(snap.talking) ? null : snap.breathingBrpm,
      0.5,
    );
    const prog = document.getElementById('baseline-progress');
    if (prog) (prog as HTMLElement).style.width = `${baselineProgress(state.baselineAcc) * 100}%`;
    const btn = document.getElementById('btn-baseline-done') as HTMLButtonElement | null;
    if (btn) btn.disabled = !baselineReady(state.baselineAcc);
  }

  if (state.view === 'practice') {
    const vh = document.getElementById('validation-hint');
    if (vh) vh.textContent = snap.validationHint;
    const th = document.getElementById('talking-hint');
    if (th) th.hidden = !snap.talking;
    applyAdaptiveUi();
  }
}

function navigate(view: View, summary?: SessionSummary): void {
  state.view = view;
  if (view === 'consent') renderConsent();
  else if (view === 'baseline') renderBaseline();
  else if (view === 'practice') renderPractice();
  else if (view === 'summary' && summary) renderSummary(summary);
}

async function wireGlobalControls(): Promise<void> {
  $('btn-stop-camera').addEventListener('click', async () => {
    await state.controller.stop();
    setCameraStatus(false, false);
    toast('Camera stopped.');
  });
  $('btn-delete-data').addEventListener('click', async () => {
    const ok = window.confirm('Delete all local Sela data on this device? This cannot be undone.');
    if (!ok) return;
    await state.controller.stop();
    await window.sela.deleteAllLocalData();
    await refreshBootstrap();
    setCameraStatus(false, false);
    showGlobalBar(false);
    toast('Local data deleted.');
    navigate('consent');
  });
}

state.controller.onSignals(onSignal);

void (async () => {
  await refreshBootstrap();
  await wireGlobalControls();
  if (state.settings?.consentGranted) {
    showGlobalBar(true);
    navigate(state.settings.baseline ? 'practice' : 'baseline');
  } else {
    navigate('consent');
  }
})();