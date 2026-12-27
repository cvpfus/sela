import {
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
import {
  BREATHING_WARMUP_SECONDS,
  PULSE_WARMUP_SECONDS,
  shouldPauseBreathingEvaluation,
} from '../shared/metrics.js';
import { QUESTION_SETS, type QuestionSetId } from '../shared/questions.js';
import { shouldOfferSimulatedMode } from '../shared/simulated.js';
import type { AppSettings, Pace, PersonalBaseline, SessionSummary } from '../shared/types.js';
import { SessionController, type SignalSnapshot } from './session-controller.js';
import {
  announce,
  formatClock,
  formatDurationMs,
  renderCameraUi,
  setSignalBadge,
  type CameraState,
  type SignalState,
} from './ui-signals.js';

type ScreenId =
  | 'screen-consent'
  | 'screen-baseline'
  | 'screen-practice'
  | 'screen-rest'
  | 'screen-summary';

const BASELINE_MAX_SECONDS = 60;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  screen: 'screen-consent' as ScreenId,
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
  sessionStartedAt: 0,
  sessionRestMs: 0,
  restStartedAt: 0,
  sessionIdStr: '',
  questionsAnswered: 0,
  manualOnly: true,
  adaptiveEnabled: true,
  pauseCueDismissedUntil: 0,
  previousScreen: 'screen-practice' as ScreenId,
  cameraUi: 'off' as CameraState,
  deleteTrigger: null as HTMLElement | null,
};

const STEP_LABELS: Record<ScreenId, string> = {
  'screen-consent': 'Step 1 of 4 · Setup',
  'screen-baseline': 'Step 2 of 4 · Baseline',
  'screen-practice': 'Step 3 of 4 · Practice',
  'screen-rest': 'Step 3 of 4 · Break',
  'screen-summary': 'Step 4 of 4 · Summary',
};

const SCREENS: ScreenId[] = [
  'screen-consent',
  'screen-baseline',
  'screen-practice',
  'screen-rest',
  'screen-summary',
];

function reducedMotion(): boolean {
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduce'
  );
}

function showShell(show: boolean): void {
  $('global-header').hidden = !show;
  $('global-footer').hidden = !show;
}

function showScreen(id: ScreenId): void {
  state.screen = id;
  SCREENS.forEach((screen) => {
    $(screen).hidden = screen !== id;
  });
  $('step-label').textContent = STEP_LABELS[id];
  $('main').scrollTop = 0;
  const heading = $(id).querySelector('h1') as HTMLElement | null;
  heading?.focus();
}

function metricSignal(
  hasStable: boolean,
  validationOk: boolean,
  inWarmup: boolean,
  paused: boolean,
): SignalState {
  if (paused) return 'paused';
  if (!validationOk) return 'low-signal';
  if (hasStable) return 'stable';
  if (inWarmup) return 'warming-up';
  return 'low-signal';
}

function initSignalBadges(): void {
  document.querySelectorAll<HTMLElement>('.sela-badge[data-signal]').forEach((el) => {
    if (el.id === 'simulated-badge' || el.id === 'talking-badge') return;
    const signal = (el.dataset.signal ?? 'warming-up') as SignalState;
    setSignalBadge(el, signal);
  });
}

async function refreshBootstrap(): Promise<void> {
  const boot = await window.sela.getBootstrap();
  state.settings = boot.settings;
  state.apiKey = boot.apiKey;
  state.hasEnvApiKey = boot.hasEnvApiKey;
  if (state.hasEnvApiKey) {
    ($('api-key') as HTMLInputElement).disabled = true;
    $('api-key-hint').textContent = '(loaded from .env)';
  }
  const noKeyHint = shouldOfferSimulatedMode(Boolean(state.apiKey), false);
  if (noKeyHint && $('sim-toggle')) {
    /* user may enable simulated mode explicitly */
  }
}

function syncConsentUi(): void {
  const allowed = ($('camera-consent') as HTMLInputElement).checked;
  ($('start-baseline') as HTMLButtonElement).disabled = !allowed;
  ($('start-preview') as HTMLButtonElement).disabled = !allowed;
}

function clearVideoPreviews(): void {
  document.querySelectorAll<HTMLVideoElement>('video[data-live-preview]').forEach((video) => {
    video.srcObject = null;
  });
}

async function stopCameraFlow(): Promise<boolean> {
  if (state.cameraUi === 'off' && !state.controller.isCameraActive()) return true;
  renderCameraUi('stopping');
  try {
    await state.controller.stop();
    clearVideoPreviews();
    $('setup-preview').hidden = true;
    $('setup-preview-empty').hidden = false;
    renderCameraUi('off');
    announce('Camera off.');
    return true;
  } catch {
    renderCameraUi('error');
    announce('Camera could not be confirmed stopped. Try stopping again.');
    return false;
  }
}

async function startCameraFlow(): Promise<boolean> {
  const consent = ($('camera-consent') as HTMLInputElement).checked;
  const simulated = ($('sim-toggle') as HTMLInputElement).checked;
  if (!consent && !simulated) return false;
  if (state.cameraUi === 'active') return true;

  renderCameraUi('starting');
  try {
    if (simulated || state.settings?.simulatedSignals) {
      await state.controller.startSimulated();
    } else {
      if (!state.apiKey) throw new Error('API key required for live camera.');
      await state.controller.startLive(state.apiKey);
    }
    $('setup-preview-empty').hidden = true;
    renderCameraUi('active');
    announce('Camera on.');
    return true;
  } catch {
    await stopCameraFlow();
    announce('Camera is not available yet. You can still practice without a camera.');
    return false;
  }
}

function enterManualPractice(): void {
  state.manualOnly = true;
  $('sensor-panel').hidden = true;
  $('manual-panel').hidden = false;
  $('talking-status').hidden = true;
  $('pause-cue').hidden = true;
  ($('adaptive-toggle') as HTMLInputElement).checked = false;
  ($('adaptive-toggle') as HTMLInputElement).disabled = true;
  state.adaptiveEnabled = false;
  ($('breath-toggle') as HTMLInputElement).checked = false;
  $('breath-panel').hidden = true;
  setSignalBadge($('practice-signal-badge'), 'paused', 'Manual mode');
}

function enterCameraPractice(): void {
  state.manualOnly = false;
  $('sensor-panel').hidden = false;
  $('manual-panel').hidden = true;
  $('talking-status').hidden = false;
  ($('adaptive-toggle') as HTMLInputElement).disabled = false;
  ($('adaptive-toggle') as HTMLInputElement).checked = state.adaptiveEnabled;
  state.adaptiveEnabled = ($('adaptive-toggle') as HTMLInputElement).checked;
}

function populateQuestionSets(): void {
  const select = $('qset') as HTMLSelectElement;
  select.innerHTML = '';
  for (const [id, set] of Object.entries(QUESTION_SETS)) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = set.title;
    select.appendChild(opt);
  }
  select.value = state.questionSetId;
}

function showQuestion(): void {
  const set = QUESTION_SETS[state.questionSetId];
  const q = set.questions[state.questionIndex];
  if (!q) {
    void finishSession();
    return;
  }
  $('question-meta').textContent = `Question ${state.questionIndex + 1} of ${set.questions.length}`;
  $('question-text').textContent = q.text;
  const isLast = state.questionIndex >= set.questions.length - 1;
  $('btn-next-question').textContent = isLast ? 'Finish and view summary' : 'Next question';
  ($('btn-prev-question') as HTMLButtonElement).disabled = state.questionIndex === 0;
  if (($('read-aloud') as HTMLInputElement).checked && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(q.text);
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }
  state.manualPause = false;
  state.manualBreak = false;
}

function currentPace(): Pace {
  const radio = document.querySelector<HTMLInputElement>('input[name="tempo"]:checked');
  return (radio?.value ?? 'unhurried') as Pace;
}

function renderBreathingVisual(snap: SignalSnapshot | null): void {
  const enabled = ($('breath-toggle') as HTMLInputElement).checked;
  const panel = $('breath-panel');
  const shape = $('breath-shape');
  panel.hidden = !enabled;
  shape.dataset.animate = 'false';
  if (!enabled || !snap) return;

  const talking = snap.talking;
  const stable = snap.validationOk && snap.breathingBrpm != null;
  if (talking || !stable) {
    shape.style.removeProperty('transform');
    $('breath-caption').textContent = 'Breathing visual paused for now.';
    return;
  }
  if (reducedMotion()) {
    shape.style.removeProperty('transform');
    $('breath-caption').textContent = 'Breathing detected. Visual is static while motion is reduced.';
    return;
  }
  const normalized =
    snap.chestValue != null ? 0.5 + (Math.sin(snap.chestValue) * 0.5 + 0.5) * 0.08 : 0.5;
  shape.style.transform = `scale(${(0.92 + normalized * 0.08).toFixed(3)})`;
  $('breath-caption').textContent = 'This visual follows detected breathing. You do not have to match it.';
}

function applyAdaptiveUi(): void {
  if (state.manualOnly || !state.adaptiveEnabled) {
    $('pause-cue').hidden = true;
    return;
  }
  const load = physiologicalLoadElevated({
    pulseBpm: state.lastSignal?.pulseBpm ?? null,
    breathingBrpm: state.lastSignal?.breathingBrpm ?? null,
    baseline: state.settings?.baseline ?? null,
    talking: state.lastSignal?.talking ?? false,
    validationOk: state.lastSignal?.validationOk ?? false,
  });
  const ui = mergeAdaptiveState(state.manualPause, state.manualBreak, load);
  const showCue =
    ui === 'pause-offered' &&
    load &&
    Date.now() > state.pauseCueDismissedUntil &&
    !state.manualBreak;
  const wasHidden = $('pause-cue').hidden;
  $('pause-cue').hidden = !showCue;
  if (showCue && wasHidden) {
    state.pauseOffersShown += 1;
    announce('Safe to take a pause.');
  }
  renderBreathingVisual(state.lastSignal);
}

function onSignal(snap: SignalSnapshot): void {
  state.lastSignal = snap;

  if (snap.processingStatus === 2 || snap.processingStatus === 3) {
    state.cameraUi = snap.processingStatus === 2 ? 'starting' : 'active';
  }
  renderCameraUi(state.cameraUi);

  if (snap.simulated) {
    $('simulated-badge').hidden = state.screen !== 'screen-practice';
    setSignalBadge($('simulated-badge'), 'paused', 'Simulated signals (testing)');
  } else {
    $('simulated-badge').hidden = true;
  }

  if (state.screen === 'screen-baseline') {
    const elapsed = snap.sessionElapsedSeconds;
    $('baseline-time').textContent = formatClock(elapsed);
    ($('baseline-progress') as HTMLProgressElement).value = Math.min(BASELINE_MAX_SECONDS, elapsed);
    $('validation-hint-baseline').textContent = snap.validationHint;
    $('talking-baseline-hint').hidden = !snap.talking;

    const pulseStable = snap.pulseBpm != null;
    const breathStable = snap.breathingBrpm != null && !snap.talking;
    setSignalBadge(
      $('pulse-signal-badge'),
      metricSignal(pulseStable, snap.validationOk, elapsed < PULSE_WARMUP_SECONDS, false),
    );
    setSignalBadge(
      $('breath-signal-badge'),
      metricSignal(
        breathStable,
        snap.validationOk,
        elapsed < BREATHING_WARMUP_SECONDS,
        snap.talking,
      ),
      snap.talking ? 'Measurement paused' : undefined,
    );
    const overall: SignalState =
      pulseStable && breathStable ? 'stable' : metricSignal(false, snap.validationOk, elapsed < 30, snap.talking);
    setSignalBadge($('baseline-overall-signal'), overall);

    state.baselineAcc = recordBaselineSample(
      state.baselineAcc,
      snap.pulseBpm,
      shouldPauseBreathingEvaluation(snap.talking) ? null : snap.breathingBrpm,
      0.5,
    );

    const ready = baselineReady(state.baselineAcc) && elapsed >= 45;
    const timedOut = elapsed >= BASELINE_MAX_SECONDS;
    if (timedOut && !ready) {
      $('baseline-context-hint').textContent =
        'Signal is not clear enough for a baseline yet. You can try again or continue without camera.';
      ($('baseline-continue') as HTMLButtonElement).disabled = false;
    } else {
      $('baseline-context-hint').textContent = ready
        ? 'Preparation complete. You can start practice when you like.'
        : warmupMessage(elapsed);
      ($('baseline-continue') as HTMLButtonElement).disabled = !ready && !timedOut;
    }
  }

  if (state.screen === 'screen-practice' && !state.manualOnly) {
    $('validation-hint-practice').textContent = snap.validationHint;
    const talking = snap.talking;
    $('talking-badge-text').textContent = talking
      ? 'Speaking · breathing measurement paused'
      : 'You can start when ready.';
    const badgeState: SignalState = talking
      ? 'paused'
      : metricSignal(
          snap.pulseBpm != null || snap.breathingBrpm != null,
          snap.validationOk,
          snap.sessionElapsedSeconds < BREATHING_WARMUP_SECONDS,
          false,
        );
    setSignalBadge($('practice-signal-badge'), badgeState);
    applyAdaptiveUi();
    renderBreathingVisual(snap);
  }
}

function warmupMessage(elapsed: number): string {
  if (elapsed < PULSE_WARMUP_SECONDS) {
    return `Pulse usually starts around ${PULSE_WARMUP_SECONDS} seconds — sit comfortably and stay still.`;
  }
  if (elapsed < BREATHING_WARMUP_SECONDS) {
    return `Breathing usually starts around ${BREATHING_WARMUP_SECONDS} seconds — chest visible, quiet breath.`;
  }
  return 'Waiting for stable readings.';
}

async function saveBaselineIfReady(): Promise<void> {
  const result = computeBaselineFromAccumulator(state.baselineAcc);
  if (!result) return;
  const baseline: PersonalBaseline = {
    ...result,
    capturedAt: new Date().toISOString(),
  };
  await window.sela.saveBaseline(baseline);
  if (state.settings) state.settings.baseline = baseline;
}

async function goManual(): Promise<void> {
  if (await stopCameraFlow()) {
    ($('camera-consent') as HTMLInputElement).checked = false;
    syncConsentUi();
    enterManualPractice();
    showScreen('screen-practice');
  }
}

async function restScreen(): Promise<void> {
  state.previousScreen =
    state.screen === 'screen-baseline' ? 'screen-baseline' : 'screen-practice';
  const wasCamera = state.controller.isCameraActive();
  if (!(await stopCameraFlow())) return;
  state.breaksTaken += 1;
  state.restStartedAt = Date.now();
  $('resume-camera').hidden = !(wasCamera && ($('camera-consent') as HTMLInputElement).checked);
  showScreen('screen-rest');
}

async function finishSession(): Promise<void> {
  await stopCameraFlow();
  const ended = Date.now();
  const activeMs = ended - state.sessionStartedAt - state.sessionRestMs;
  const summary: SessionSummary = {
    id: state.sessionIdStr,
    startedAt: new Date(state.sessionStartedAt).toISOString(),
    endedAt: new Date(ended).toISOString(),
    questionSetId: state.questionSetId,
    questionsAnswered: state.questionsAnswered,
    pauseOffersShown: state.pauseOffersShown,
    breaksTaken: state.breaksTaken,
    paceUsed: currentPace(),
    usedSimulatedSignals: Boolean(
      ($('sim-toggle') as HTMLInputElement).checked || state.settings?.simulatedSignals,
    ),
    notes: 'You chose your pace. No fluency scores — only what you decided to practice.',
  };
  await window.sela.appendSession(summary);
  $('summary-lead').textContent = summary.notes;
  $('summary-duration').textContent = formatDurationMs(activeMs);
  $('summary-questions').textContent = String(summary.questionsAnswered);
  $('summary-pauses').textContent = String(summary.breaksTaken);
  showScreen('screen-summary');
}

function startPracticeSession(): void {
  state.sessionIdStr = crypto.randomUUID();
  state.sessionStartedAt = Date.now();
  state.sessionRestMs = 0;
  state.questionIndex = 0;
  state.questionsAnswered = 0;
  state.pauseOffersShown = 0;
  state.breaksTaken = 0;
  populateQuestionSets();
  showQuestion();
}

async function beginBaseline(): Promise<void> {
  state.baselineAcc = createBaselineAccumulator();
  const sim = ($('sim-toggle') as HTMLInputElement).checked;
  state.settings = await window.sela.saveSettings({
    consentGranted: true,
    simulatedSignals: sim,
  });
  if (!sim) {
    const keyInput = ($('api-key') as HTMLInputElement).value.trim();
    if (keyInput && !state.hasEnvApiKey) {
      state.apiKey = keyInput;
      await window.sela.saveSettings({ apiKeyStored: keyInput });
    }
    if (state.apiKey) {
      try {
        const readiness = await window.sela.checkDeviceReadiness(state.apiKey);
        announce(`Device readiness: ${readiness.verdict}`);
      } catch {
        /* optional */
      }
    }
    if (!(await startCameraFlow())) {
      await goManual();
      return;
    }
  } else {
    await startCameraFlow();
  }
  showShell(true);
  showScreen('screen-baseline');
}

function wireUi(): void {
  initSignalBadges();
  renderCameraUi('off');
  populateQuestionSets();
  syncConsentUi();

  $('camera-consent').addEventListener('change', async () => {
    syncConsentUi();
    if (!($('camera-consent') as HTMLInputElement).checked) await stopCameraFlow();
  });

  $('start-preview').addEventListener('click', () => void startCameraFlow());
  $('start-baseline').addEventListener('click', () => void beginBaseline());

  $('start-manual').addEventListener('click', async () => {
    const sim = ($('sim-toggle') as HTMLInputElement).checked;
    state.settings = await window.sela.saveSettings({
      consentGranted: false,
      simulatedSignals: sim,
    });
    state.adaptiveEnabled = false;
    await stopCameraFlow();
    startPracticeSession();
    enterManualPractice();
    showShell(true);
    showScreen('screen-practice');
  });

  $('baseline-continue').addEventListener('click', async () => {
    await saveBaselineIfReady();
    if (state.controller.isCameraActive() || ($('sim-toggle') as HTMLInputElement).checked) {
      enterCameraPractice();
      state.adaptiveEnabled = ($('adaptive-toggle') as HTMLInputElement).checked;
    } else {
      enterManualPractice();
    }
    startPracticeSession();
    if (!state.manualOnly) void startCameraFlow();
    showScreen('screen-practice');
  });

  $('btn-next-question').addEventListener('click', () => {
    state.questionsAnswered += 1;
    state.questionIndex += 1;
    const set = QUESTION_SETS[state.questionSetId];
    if (state.questionIndex >= set.questions.length) void finishSession();
    else showQuestion();
  });

  $('btn-skip-question').addEventListener('click', () => {
    state.questionIndex += 1;
    const set = QUESTION_SETS[state.questionSetId];
    if (state.questionIndex >= set.questions.length) void finishSession();
    else showQuestion();
  });

  $('btn-prev-question').addEventListener('click', () => {
    if (state.questionIndex > 0) {
      state.questionIndex -= 1;
      showQuestion();
    }
  });

  $('btn-pause').addEventListener('click', () => {
    state.manualPause = true;
    state.pauseOffersShown += 1;
    applyAdaptiveUi();
  });

  $('btn-thinking').addEventListener('click', () => {
    state.manualExtraThinking = true;
    const pace = currentPace();
    const delay = nextQuestionDelayMs(pace, false, true);
    announce(`Extra thinking time noted (${Math.round(delay / 1000)}s before a suggested next step).`);
  });

  $('qset').addEventListener('change', () => {
    state.questionSetId = ($('qset') as HTMLSelectElement).value as QuestionSetId;
    state.questionIndex = 0;
    showQuestion();
  });

  $('read-aloud').addEventListener('change', async () => {
    state.settings = await window.sela.saveSettings({
      readAloud: ($('read-aloud') as HTMLInputElement).checked,
    });
  });

  document.querySelectorAll<HTMLInputElement>('input[name="tempo"]').forEach((input) => {
    input.addEventListener('change', async () => {
      state.settings = await window.sela.saveSettings({ pace: currentPace() });
    });
  });

  $('adaptive-toggle').addEventListener('change', () => {
    state.adaptiveEnabled = ($('adaptive-toggle') as HTMLInputElement).checked;
    applyAdaptiveUi();
  });

  $('dismiss-cue').addEventListener('click', () => {
    $('pause-cue').hidden = true;
    state.pauseCueDismissedUntil = Date.now() + 2 * 60 * 1000;
    $('practice-heading').focus();
  });

  $('toggle-preview').addEventListener('click', () => {
    const video = $('practice-preview');
    video.hidden = !video.hidden;
    $('toggle-preview').textContent = video.hidden ? 'Show preview' : 'Hide preview';
  });

  $('breath-toggle').addEventListener('change', () => renderBreathingVisual(state.lastSignal));

  $('finish-session').addEventListener('click', () => void finishSession());
  $('resume-manual').addEventListener('click', () => {
    if (state.restStartedAt) state.sessionRestMs += Date.now() - state.restStartedAt;
    enterManualPractice();
    showScreen(state.previousScreen === 'screen-baseline' ? 'screen-practice' : state.previousScreen);
  });
  $('resume-camera').addEventListener('click', async () => {
    if (state.restStartedAt) state.sessionRestMs += Date.now() - state.restStartedAt;
    if (await startCameraFlow()) {
      enterCameraPractice();
      setSignalBadge($('practice-signal-badge'), 'warming-up');
      showScreen(state.previousScreen === 'screen-baseline' ? 'screen-practice' : state.previousScreen);
    }
  });

  $('new-session').addEventListener('click', async () => {
    await stopCameraFlow();
    ($('camera-consent') as HTMLInputElement).checked = false;
    ($('reflection') as HTMLTextAreaElement).value = '';
    syncConsentUi();
    showScreen('screen-consent');
  });

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', () => renderBreathingVisual(state.lastSignal));
  $('reduce-motion').addEventListener('change', (event) => {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
    renderBreathingVisual(state.lastSignal);
  });

  $('theme-dark').addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).checked) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
  });

  document.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'stop-camera') {
      if (state.cameraUi === 'off') return;
      const stopped = await stopCameraFlow();
      if (stopped) {
        ($('camera-consent') as HTMLInputElement).checked = false;
        syncConsentUi();
        if (state.screen === 'screen-practice') enterManualPractice();
        if (state.screen === 'screen-rest') $('resume-camera').hidden = true;
      }
    } else if (action === 'open-delete') {
      state.deleteTrigger = button;
      $('delete-error').hidden = true;
      ($('delete-dialog') as HTMLDialogElement).showModal();
      $('delete-cancel').focus();
    } else if (action === 'rest') {
      await restScreen();
    } else if (action === 'manual') {
      await goManual();
    } else if (action === 'finish') {
      if (state.restStartedAt) state.sessionRestMs += Date.now() - state.restStartedAt;
      await finishSession();
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      document.querySelector<HTMLElement>('[data-action="stop-camera"]')?.click();
    }
  });

  const dialog = $('delete-dialog') as HTMLDialogElement;
  $('delete-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (state.deleteTrigger?.isConnected && !state.deleteTrigger.closest('[hidden]')) {
      state.deleteTrigger.focus();
    }
  });
  $('delete-confirm').addEventListener('click', async () => {
    const confirmBtn = $('delete-confirm') as HTMLButtonElement;
    confirmBtn.disabled = true;
    ($('delete-cancel') as HTMLButtonElement).disabled = true;
    try {
      if (!(await stopCameraFlow())) throw new Error('camera');
      await window.sela.deleteAllLocalData();
      await refreshBootstrap();
      ($('camera-consent') as HTMLInputElement).checked = false;
      ($('reflection') as HTMLTextAreaElement).value = '';
      syncConsentUi();
      enterManualPractice();
      state.deleteTrigger = null;
      dialog.close();
      showScreen('screen-consent');
      announce('Local data deleted.');
    } catch {
      $('delete-error').textContent = 'Deletion did not finish. Check the camera and try again.';
      $('delete-error').hidden = false;
    } finally {
      confirmBtn.disabled = false;
      ($('delete-cancel') as HTMLButtonElement).disabled = false;
    }
  });
}

state.controller.onSignals((snap) => {
  if (snap.processingStatus === 2) state.cameraUi = 'starting';
  else if (snap.processingStatus === 3) state.cameraUi = 'active';
  else if (snap.processingStatus === 4) state.cameraUi = 'stopping';
  else if (state.controller.isCameraActive() || snap.simulated) state.cameraUi = 'active';
  else if (!state.controller.isCameraActive() && state.cameraUi !== 'stopping' && state.cameraUi !== 'error') {
    state.cameraUi = 'off';
  }
  onSignal(snap);
});

void (async () => {
  wireUi();
  await refreshBootstrap();
  if (state.settings?.pace) {
    const pace = state.settings.pace;
    const radio = document.querySelector<HTMLInputElement>(`input[name="tempo"][value="${pace}"]`);
    if (radio) radio.checked = true;
  }
  ($('read-aloud') as HTMLInputElement).checked = state.settings?.readAloud ?? false;
  if (state.settings?.consentGranted) {
    showShell(true);
    if (state.settings.baseline) {
      state.manualOnly = false;
      startPracticeSession();
      enterCameraPractice();
      showScreen('screen-practice');
    } else {
      showScreen('screen-baseline');
    }
  } else {
    showScreen('screen-consent');
  }
})();