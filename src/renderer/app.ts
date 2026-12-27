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
import type { AppSettings, Pace, PersonalBaseline, SessionSummary } from '../shared/types.js';
import {
  SessionController,
  SmartSpectraErrorCode,
  type CameraPhase,
  type SignalSnapshot,
} from './session-controller.js';
import { clearAllPreviewVideos } from './live-preview.js';
import { VideoFpsMonitor } from './video-fps-monitor.js';
import {
  announce,
  formatClock,
  formatDurationMs,
  phaseToCameraUi,
  renderCameraUi,
  setSignalBadge,
  type SignalState,
} from './ui-signals.js';

type ScreenId =
  | 'screen-consent'
  | 'screen-baseline'
  | 'screen-practice'
  | 'screen-rest'
  | 'screen-summary';

const BASELINE_MAX_SECONDS = 60;
const REGISTER_URL = 'https://physiology.presagetech.com/auth/register';
const MIN_MEASUREMENT_FPS = 25;
const fpsMonitor = new VideoFpsMonitor();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  screen: 'screen-consent' as ScreenId,
  settings: null as AppSettings | null,
  baseline: null as PersonalBaseline | null,
  hasEnvApiKey: false,
  writeGeneration: 0,
  controller: new SessionController(),
  baselineAcc: createBaselineAccumulator() as BaselineAccumulator,
  baselineElapsedSec: 0,
  baselineTimer: null as ReturnType<typeof setInterval> | null,
  lastSignal: null as SignalSnapshot | null,
  questionSetId: 'introduction' as QuestionSetId,
  questionIndex: 0,
  manualPause: false,
  manualBreak: false,
  pauseOffersShown: 0,
  breaksTaken: 0,
  sessionStartedAt: 0,
  sessionRestMs: 0,
  restStartedAt: 0,
  sessionIdStr: '',
  questionsAnswered: 0,
  manualOnly: true,
  adaptiveEnabled: true,
  pauseCueDismissedUntil: 0,
  previousScreen: 'screen-practice' as ScreenId,
  sessionFinalized: false,
  practiceInitialized: false,
  lastSignalAt: 0,
  cameraStats: { width: 0, height: 0, fps: 0 },
  sdkDeliveryFps: 0,
  lastSignalUiMs: 0,
  lastStatsUiMs: 0,
  lowCpuAutoTripped: false,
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

function showScreen(id: ScreenId): void {
  state.screen = id;
  SCREENS.forEach((screen) => {
    $(screen).hidden = screen !== id;
  });
  $('step-label').textContent = STEP_LABELS[id];
  $('main').scrollTop = 0;
  const heading = $(id).querySelector('h1') as HTMLElement | null;
  heading?.focus();
  if (id === 'screen-baseline') startBaselineClock();
  else stopBaselineClock();
  refreshCameraPreviewAndStats();
}

function showUiError(message: string): void {
  const el = $('ui-error');
  el.textContent = message;
  el.hidden = false;
  announce(message);
}

async function runUiAction(label: string, fn: () => Promise<void>): Promise<void> {
  $('ui-error').hidden = true;
  try {
    await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : `${label} failed.`;
    showUiError(msg);
  }
}

function initSignalBadges(): void {
  document.querySelectorAll<HTMLElement>('.sela-badge[data-signal]').forEach((el) => {
    if (el.id === 'simulated-badge' || el.id === 'talking-badge') return;
    setSignalBadge(el, (el.dataset.signal ?? 'warming-up') as SignalState);
  });
}

async function refreshBootstrap(): Promise<void> {
  const boot = await window.sela.getBootstrap();
  state.settings = boot.settings;
  state.baseline = boot.baseline;
  state.hasEnvApiKey = boot.hasEnvApiKey;
  state.writeGeneration = boot.writeGeneration;
  if (state.hasEnvApiKey) {
    ($('api-key') as HTMLInputElement).disabled = true;
    $('api-key-hint').textContent = '(loaded from .env)';
  }
  ($('sim-toggle') as HTMLInputElement).checked = boot.settings.preferSimulatedSignals;
  ($('read-aloud') as HTMLInputElement).checked = boot.settings.readAloud;
  ($('theme-dark') as HTMLInputElement).checked = boot.settings.preferDarkTheme;
  ($('reduce-motion') as HTMLInputElement).checked = boot.settings.preferReducedMotion;
  ($('low-cpu-preview') as HTMLInputElement).checked = boot.settings.preferLowCpuPreview;
  applyLowCpuPreview(boot.settings.preferLowCpuPreview, false);
  if (boot.settings.preferDarkTheme) document.documentElement.dataset.theme = 'dark';
  if (boot.settings.preferReducedMotion) document.documentElement.dataset.motion = 'reduce';
  const pace = boot.settings.pace;
  document.querySelector<HTMLInputElement>(`input[name="tempo"][value="${pace}"]`)?.click();
}

async function persistSettings(partial: Partial<AppSettings>): Promise<void> {
  state.writeGeneration = await window.sela.getWriteGeneration();
  state.settings = await window.sela.saveSettings(partial, state.writeGeneration);
}

async function persistSummaryReflection(): Promise<void> {
  if (!state.sessionIdStr || state.screen !== 'screen-summary') return;
  const reflection = ($('reflection') as HTMLTextAreaElement).value;
  state.writeGeneration = await window.sela.getWriteGeneration();
  await window.sela.updateSessionReflection(state.sessionIdStr, reflection, state.writeGeneration);
}

async function resolveApiKeyForSession(): Promise<string> {
  if (!state.hasEnvApiKey) {
    const typed = ($('api-key') as HTMLInputElement).value.trim();
    if (typed) {
      state.writeGeneration = await window.sela.getWriteGeneration();
      await window.sela.saveApiKey(typed, state.writeGeneration);
    }
  }
  const { apiKey } = await window.sela.resolveApiKey();
  return apiKey;
}

function syncConsentUi(): void {
  const allowed = ($('camera-consent') as HTMLInputElement).checked;
  ($('start-baseline') as HTMLButtonElement).disabled = !allowed;
  ($('start-preview') as HTMLButtonElement).disabled = !allowed;
  void window.sela.setSessionConsent(allowed);
}

function syncCameraUiFromPhase(phase: CameraPhase): void {
  renderCameraUi(phaseToCameraUi(phase));
  const live = phase === 'live' || phase === 'starting';
  if (live) document.documentElement.dataset.capture = 'active';
  else delete document.documentElement.dataset.capture;
}

function applyLowCpuPreview(enabled: boolean, persist: boolean): void {
  state.controller.setLowCpuPreview(enabled);
  ($('low-cpu-preview') as HTMLInputElement).checked = enabled;
  if (persist) void persistSettings({ preferLowCpuPreview: enabled });
  refreshCameraPreviewAndStats();
}

function maybeAutoLowCpuPreview(): void {
  if (state.controller.isLowCpuPreview() || state.lowCpuAutoTripped) return;
  const phase = state.controller.getCameraPhase();
  if (phase !== 'live' && phase !== 'starting') return;
  const camFps = state.cameraStats.fps;
  const sdkFps = state.sdkDeliveryFps;
  const previewLikelyCostly = camFps >= MIN_MEASUREMENT_FPS && sdkFps > 0 && sdkFps < MIN_MEASUREMENT_FPS;
  const cameraStruggling = camFps > 0 && camFps < MIN_MEASUREMENT_FPS;
  if (previewLikelyCostly || cameraStruggling) {
    state.lowCpuAutoTripped = true;
    applyLowCpuPreview(true, false);
    announce('Low-CPU mode enabled — live preview hidden to help frame rate.');
  }
}

function clearVideoPreviews(): void {
  fpsMonitor.stop();
  hideCameraStats();
  clearAllPreviewVideos();
}

function hideCameraStats(): void {
  document.querySelectorAll<HTMLElement>('[data-camera-stats]').forEach((el) => {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('sela-camera-stats--low');
  });
}

function refreshCameraPreviewAndStats(): void {
  const phase = state.controller.getCameraPhase();
  if (phase === 'live' || phase === 'starting') {
    const video = state.controller.refreshPreviewAttachment();
    fpsMonitor.stop();
    if (video) {
      fpsMonitor.watch(video, (stats) => {
        state.cameraStats = stats;
        maybeAutoLowCpuPreview();
        updateCameraStatsDisplay();
      });
    } else if (state.controller.isLowCpuPreview()) {
      updateCameraStatsDisplay();
    }
    return;
  }
  fpsMonitor.stop();
  hideCameraStats();
}

function updateCameraStatsDisplay(): void {
  const now = performance.now();
  if (state.lastStatsUiMs > 0 && now - state.lastStatsUiMs < 250) return;
  state.lastStatsUiMs = now;

  const phase = state.controller.getCameraPhase();
  if (phase !== 'live' && phase !== 'starting' && phase !== 'simulated') {
    hideCameraStats();
    return;
  }
  const { width, height, fps } = state.cameraStats;
  const sdkFps = state.sdkDeliveryFps;
  if (!width && !fps && !sdkFps && phase !== 'simulated') {
    hideCameraStats();
    return;
  }
  let line = '';
  if (phase === 'simulated') {
    line = 'Simulated signals · no live camera';
  } else if (width > 0 || fps > 0 || sdkFps > 0) {
    const camPart = width > 0 ? `${width}×${height}` : 'camera active';
    const camFpsPart = fps > 0 ? `${fps} fps` : 'measuring camera fps…';
    const sdkPart = sdkFps > 0 ? ` · SDK ${sdkFps} fps` : '';
    line = `${camPart} · ${camFpsPart}${sdkPart}`;
    if (state.controller.isLowCpuPreview()) {
      line += ' · Low-CPU preview off';
    }
    const bottleneck = sdkFps > 0 ? sdkFps : fps;
    if (bottleneck > 0 && bottleneck < MIN_MEASUREMENT_FPS) {
      line += ' · need about 25 fps for stable measurement';
    }
  }
  document.querySelectorAll<HTMLElement>('[data-camera-stats]').forEach((el) => {
    const section = el.closest('section');
    const visible = Boolean(section && !section.hidden);
    el.hidden = !line || !visible;
    if (el.hidden) return;
    el.textContent = line;
    el.classList.toggle('sela-camera-stats--low', fps > 0 && fps < MIN_MEASUREMENT_FPS);
  });
}

function showLowFpsRecovery(snap: SignalSnapshot): void {
  const { width, height, fps } = state.cameraStats;
  const sdkFps = state.sdkDeliveryFps;
  const res = width > 0 ? `${width}×${height}` : 'your camera resolution';
  const camLine = fps > 0 ? `Camera about ${fps} fps` : 'Camera fps unavailable';
  const sdkLine = sdkFps > 0 ? ` · SmartSpectra received about ${sdkFps} fps` : '';
  $('low-fps-detail').textContent =
    snap.lastSdkError?.replace(/^\d+:\s*/, '') ??
    `${camLine}${sdkLine} at ${res}. Measurement needs sustained delivery around 25–30 fps. Try Low-CPU mode or close other heavy apps.`;
  $('low-fps-recovery').hidden = false;
  $('ui-error').hidden = true;
  announce('Camera frame rate is too low. You can retry or continue without camera.');
}

function hideLowFpsRecovery(): void {
  $('low-fps-recovery').hidden = true;
}

async function stopCameraFlow(): Promise<boolean> {
  try {
    await state.controller.stop();
    clearVideoPreviews();
    $('setup-preview').hidden = true;
    $('setup-preview-empty').hidden = false;
    syncCameraUiFromPhase(state.controller.getCameraPhase());
    return state.controller.getCameraPhase() === 'off';
  } catch {
    syncCameraUiFromPhase(state.controller.getCameraPhase());
    return false;
  }
}

async function startCameraFlow(): Promise<boolean> {
  state.lowCpuAutoTripped = false;
  const preferLowCpu = ($('low-cpu-preview') as HTMLInputElement).checked;
  applyLowCpuPreview(preferLowCpu, false);
  const sim = ($('sim-toggle') as HTMLInputElement).checked;
  const consent = ($('camera-consent') as HTMLInputElement).checked;
  if (!sim && !consent) return false;
  try {
    if (sim) {
      await state.controller.startSimulated();
    } else {
      const key = await resolveApiKeyForSession();
      if (!key) throw new Error('API key required for live camera.');
      await state.controller.startLive(key);
    }
    syncCameraUiFromPhase(state.controller.getCameraPhase());
    refreshCameraPreviewAndStats();
    announce(state.controller.isSimulated() ? 'Simulated signals active.' : 'Camera on.');
    return state.controller.isCameraActive();
  } catch (err) {
    showUiError(err instanceof Error ? err.message : 'Camera could not start.');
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

function readAloudRateForPace(pace: Pace): number {
  if (pace === 'unhurried') return 0.82;
  if (pace === 'standard') return 1.05;
  return 0.92;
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
  announce(`Question ${state.questionIndex + 1}: ${q.text}`);
  const isLast = state.questionIndex >= set.questions.length - 1;
  $('btn-next-question').textContent = isLast ? 'Finish and view summary' : 'Next question';
  ($('btn-prev-question') as HTMLButtonElement).disabled = state.questionIndex === 0;
  if (($('read-aloud') as HTMLInputElement).checked && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(q.text);
    utter.rate = readAloudRateForPace(currentPace());
    window.speechSynthesis.speak(utter);
  }
  state.manualPause = false;
  state.manualBreak = false;
}

function currentPace(): Pace {
  const radio = document.querySelector<HTMLInputElement>('input[name="tempo"]:checked');
  return (radio?.value ?? 'unhurried') as Pace;
}

function startPracticeSession(): void {
  state.sessionIdStr = crypto.randomUUID();
  state.sessionStartedAt = Date.now();
  state.sessionRestMs = 0;
  state.restStartedAt = 0;
  state.sessionFinalized = false;
  state.practiceInitialized = true;
  state.questionIndex = 0;
  state.questionsAnswered = 0;
  state.pauseOffersShown = 0;
  state.breaksTaken = 0;
  populateQuestionSets();
  showQuestion();
}

function renderBreathingVisual(snap: SignalSnapshot | null): void {
  const enabled = ($('breath-toggle') as HTMLInputElement).checked;
  const panel = $('breath-panel');
  const shape = $('breath-shape');
  panel.hidden = !enabled;
  shape.dataset.animate = 'false';
  if (!enabled || !snap) return;
  if (snap.talking || !snap.validationOk || snap.breathingBrpm == null) {
    shape.style.removeProperty('transform');
    $('breath-caption').textContent = 'Breathing visual paused for now.';
    return;
  }
  if (reducedMotion()) {
    shape.style.removeProperty('transform');
    $('breath-caption').textContent = 'Breathing detected. Visual is static while motion is reduced.';
    return;
  }
  let normalized = 0.5;
  if (snap.chestValue != null) {
    normalized = 0.5 + (Math.sin(snap.chestValue) * 0.5 + 0.5) * 0.08;
  } else if (snap.breathingBrpm != null) {
    const phase = (Date.now() / 1000) * (snap.breathingBrpm / 60) * Math.PI * 2;
    normalized = 0.5 + Math.sin(phase) * 0.04;
  }
  shape.style.transform = `scale(${(0.92 + normalized * 0.08).toFixed(3)})`;
  $('breath-caption').textContent = 'This visual follows detected breathing. You do not have to match it.';
}

function applyAdaptiveUi(forcePauseCue = false): void {
  if (forcePauseCue && state.manualPause) {
    $('pause-cue').hidden = false;
    if (!state.manualOnly) renderBreathingVisual(state.lastSignal);
    return;
  }
  if (state.manualOnly) {
    $('pause-cue').hidden = !state.manualPause;
    return;
  }
  const load =
    state.adaptiveEnabled &&
    physiologicalLoadElevated({
      pulseBpm: state.lastSignal?.pulseBpm ?? null,
      breathingBrpm: state.lastSignal?.breathingBrpm ?? null,
      baseline: state.baseline,
      talking: state.lastSignal?.talking ?? false,
      validationOk: state.lastSignal?.validationOk ?? false,
    });
  const ui = mergeAdaptiveState(state.manualPause, state.manualBreak, load);
  const showCue =
    (forcePauseCue || ui === 'pause-offered') &&
    (forcePauseCue || load) &&
    Date.now() > state.pauseCueDismissedUntil &&
    !state.manualBreak;
  const wasHidden = $('pause-cue').hidden;
  $('pause-cue').hidden = !showCue;
  if (showCue && wasHidden && load) {
    state.pauseOffersShown += 1;
    announce('Safe to take a pause.');
  }
  renderBreathingVisual(state.lastSignal);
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

function startBaselineClock(): void {
  stopBaselineClock();
  state.baselineElapsedSec = 0;
  state.baselineAcc = createBaselineAccumulator();
  state.baselineTimer = setInterval(() => {
    state.baselineElapsedSec += 1;
    state.baselineAcc = recordBaselineSample(state.baselineAcc, null, null, 1);
    updateBaselineUi();
  }, 1000);
}

function stopBaselineClock(): void {
  if (state.baselineTimer) {
    clearInterval(state.baselineTimer);
    state.baselineTimer = null;
  }
}

function updateBaselineUi(): void {
  const elapsed = state.baselineElapsedSec;
  const snap = state.lastSignal;
  $('baseline-time').textContent = formatClock(elapsed);
  ($('baseline-progress') as HTMLProgressElement).value = Math.min(BASELINE_MAX_SECONDS, elapsed);
  if (snap) {
    $('validation-hint-baseline').textContent = snap.validationHint;
    $('talking-baseline-hint').hidden = !snap.talking;
    setSignalBadge(
      $('pulse-signal-badge'),
      metricSignal(snap.pulseBpm != null, snap.validationOk, elapsed < PULSE_WARMUP_SECONDS, false),
    );
    setSignalBadge(
      $('breath-signal-badge'),
      metricSignal(
        snap.breathingBrpm != null,
        snap.validationOk,
        elapsed < BREATHING_WARMUP_SECONDS,
        snap.talking,
      ),
      snap.talking ? 'Measurement paused' : undefined,
    );
    setSignalBadge(
      $('baseline-overall-signal'),
      metricSignal(snap.pulseBpm != null && snap.breathingBrpm != null, snap.validationOk, elapsed < 30, snap.talking),
    );
  }
  const ready = baselineReady(state.baselineAcc, elapsed) && elapsed >= 45;
  const timedOut = elapsed >= BASELINE_MAX_SECONDS;
  if (timedOut && !ready) {
    $('baseline-context-hint').textContent =
      'Signal is not clear enough for a baseline yet. Try again or continue without camera.';
    ($('baseline-continue') as HTMLButtonElement).disabled = false;
  } else {
    $('baseline-context-hint').textContent = ready
      ? 'Preparation complete. You can start practice when you like.'
      : warmupMessage(elapsed);
    ($('baseline-continue') as HTMLButtonElement).disabled = !ready && !timedOut;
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
  if (!baselineReady(state.baselineAcc)) return;
  const result = computeBaselineFromAccumulator(state.baselineAcc);
  if (!result) return;
  const baseline: PersonalBaseline = {
    ...result,
    capturedAt: new Date().toISOString(),
  };
  state.writeGeneration = await window.sela.getWriteGeneration();
  state.baseline = await window.sela.saveBaseline(baseline, state.writeGeneration);
}

async function goManual(): Promise<void> {
  await stopCameraFlow();
  ($('camera-consent') as HTMLInputElement).checked = false;
  await window.sela.setSessionConsent(false);
  syncConsentUi();
  if (!state.practiceInitialized) startPracticeSession();
  enterManualPractice();
  showScreen('screen-practice');
}

async function restScreen(): Promise<void> {
  state.previousScreen =
    state.screen === 'screen-baseline' ? 'screen-baseline' : 'screen-practice';
  if (!(await stopCameraFlow())) return;
  state.breaksTaken += 1;
  state.restStartedAt = Date.now();
  $('resume-camera').hidden = !($('camera-consent') as HTMLInputElement).checked;
  showScreen('screen-rest');
}

async function finishSession(): Promise<void> {
  if (state.sessionFinalized) return;
  state.sessionFinalized = true;
  await stopCameraFlow();
  const ended = Date.now();
  if (state.restStartedAt) {
    state.sessionRestMs += ended - state.restStartedAt;
    state.restStartedAt = 0;
  }
  const activeMs = Math.max(0, ended - state.sessionStartedAt - state.sessionRestMs);
  const reflection = ($('reflection') as HTMLTextAreaElement).value.trim();
  const summary: SessionSummary = {
    id: state.sessionIdStr || crypto.randomUUID(),
    startedAt: new Date(state.sessionStartedAt || ended).toISOString(),
    endedAt: new Date(ended).toISOString(),
    questionSetId: state.questionSetId,
    questionsAnswered: state.questionsAnswered,
    pauseOffersShown: state.pauseOffersShown,
    breaksTaken: state.breaksTaken,
    paceUsed: currentPace(),
    usedSimulatedSignals: ($('sim-toggle') as HTMLInputElement).checked,
    notes: 'You chose your pace. No fluency scores — only what you decided to practice.',
    reflection: reflection || undefined,
  };
  state.writeGeneration = await window.sela.getWriteGeneration();
  await window.sela.appendSession(summary, state.writeGeneration);
  $('summary-lead').textContent = summary.notes;
  $('summary-duration').textContent = formatDurationMs(activeMs);
  $('summary-questions').textContent = String(summary.questionsAnswered);
  $('summary-pauses').textContent = String(summary.breaksTaken);
  showScreen('screen-summary');
}

async function beginBaseline(): Promise<void> {
  const sim = ($('sim-toggle') as HTMLInputElement).checked;
  await persistSettings({ preferSimulatedSignals: sim });
  await window.sela.setSessionConsent(($('camera-consent') as HTMLInputElement).checked);
  if (!sim) {
    await stopCameraFlow();
    const key = await resolveApiKeyForSession();
    if (key) {
      const readiness = await window.sela.checkDeviceReadiness(key);
      if (readiness.verdict === 'blocked') {
        showUiError('Device readiness blocked. You can retry or practice without camera.');
        return;
      }
      announce(`Device readiness: ${readiness.verdict}`);
    }
    if (!(await startCameraFlow())) {
      await goManual();
      return;
    }
  } else if (!(await startCameraFlow())) {
    showUiError('Simulated signals could not start. Try again or practice without camera.');
    return;
  }
  showScreen('screen-baseline');
}

function resetAppAfterDelete(): void {
  state.controller.clearSecrets();
  state.lastSignal = null;
  state.baseline = null;
  state.baselineAcc = createBaselineAccumulator();
  state.baselineElapsedSec = 0;
  state.practiceInitialized = false;
  state.sessionFinalized = false;
  state.restStartedAt = 0;
  ($('api-key') as HTMLInputElement).value = '';
  ($('camera-consent') as HTMLInputElement).checked = false;
  ($('sim-toggle') as HTMLInputElement).checked = false;
  ($('reflection') as HTMLTextAreaElement).value = '';
  syncConsentUi();
  window.speechSynthesis?.cancel();
  enterManualPractice();
  showScreen('screen-consent');
}

function onSignal(snap: SignalSnapshot): void {
  state.lastSignal = snap;
  state.lastSignalAt = Date.now();
  state.sdkDeliveryFps = snap.sdkDeliveryFps;
  syncCameraUiFromPhase(snap.cameraPhase);

  if (snap.sdkErrorCode === SmartSpectraErrorCode.kSustainedLowFrameRate && snap.cameraPhase === 'error') {
    showLowFpsRecovery(snap);
  } else if (snap.lastSdkError && snap.cameraPhase === 'error') {
    hideLowFpsRecovery();
    showUiError(snap.lastSdkError);
  } else if (snap.cameraPhase === 'live' || snap.cameraPhase === 'starting') {
    hideLowFpsRecovery();
  }
  updateCameraStatsDisplay();

  const uiNow = performance.now();
  const throttleDom = uiNow - state.lastSignalUiMs < 100;
  if (!throttleDom) state.lastSignalUiMs = uiNow;

  $('simulated-badge').hidden = !(state.screen === 'screen-practice' && snap.simulated);

  if (state.screen === 'screen-baseline' && snap) {
    state.baselineAcc = recordBaselineSample(
      state.baselineAcc,
      snap.pulseBpm,
      shouldPauseBreathingEvaluation(snap.talking) ? null : snap.breathingBrpm,
      0,
    );
    if (!throttleDom) updateBaselineUi();
  }

  if (state.screen === 'screen-practice' && !state.manualOnly && !throttleDom) {
    $('validation-hint-practice').textContent = snap.validationHint;
    $('talking-badge-text').textContent = snap.talking
      ? 'Speaking · breathing measurement paused'
      : 'You can start when ready.';
    setSignalBadge(
      $('practice-signal-badge'),
      metricSignal(
        snap.pulseBpm != null || snap.breathingBrpm != null,
        snap.validationOk,
        snap.sessionElapsedSeconds < BREATHING_WARMUP_SECONDS,
        snap.talking,
      ),
    );
    applyAdaptiveUi();
  }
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

  $('start-preview').addEventListener('click', () => void runUiAction('Preview', async () => { await startCameraFlow(); }));
  $('start-baseline').addEventListener('click', () => void runUiAction('Baseline', () => beginBaseline()));

  $('start-manual').addEventListener('click', () =>
    void runUiAction('Manual practice', async () => {
      await persistSettings({
        preferSimulatedSignals: ($('sim-toggle') as HTMLInputElement).checked,
      });
      await stopCameraFlow();
      await window.sela.setSessionConsent(false);
      startPracticeSession();
      enterManualPractice();
      showScreen('screen-practice');
    }),
  );

  $('btn-open-register').addEventListener('click', () =>
    void window.sela.openExternal(REGISTER_URL),
  );

  $('retry-camera').addEventListener('click', () =>
    void runUiAction('Retry camera', async () => {
      hideLowFpsRecovery();
      $('ui-error').hidden = true;
      if (!(await startCameraFlow())) {
        showUiError('Camera could not restart. You can continue without camera.');
      }
    }),
  );

  const enableLowCpu = () => applyLowCpuPreview(true, true);
  $('low-cpu-mode').addEventListener('click', enableLowCpu);
  $('toggle-low-cpu').addEventListener('click', enableLowCpu);
  $('low-cpu-preview').addEventListener('change', (event) => {
    const checked = (event.target as HTMLInputElement).checked;
    applyLowCpuPreview(checked, true);
  });

  $('baseline-continue').addEventListener('click', () =>
    void runUiAction('Start practice', async () => {
      await saveBaselineIfReady();
      const sim = ($('sim-toggle') as HTMLInputElement).checked;
      if (state.controller.isCameraActive() || sim) {
        enterCameraPractice();
        state.adaptiveEnabled = ($('adaptive-toggle') as HTMLInputElement).checked;
      } else {
        enterManualPractice();
      }
      startPracticeSession();
      if (!state.manualOnly) await startCameraFlow();
      showScreen('screen-practice');
    }),
  );

  $('btn-next-question').addEventListener('click', () => {
    state.questionsAnswered += 1;
    state.questionIndex += 1;
    showQuestion();
  });

  $('btn-skip-question').addEventListener('click', () => {
    state.questionIndex += 1;
    showQuestion();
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
    applyAdaptiveUi(true);
    announce('Pause noted. Take your time.');
  });

  $('btn-thinking').addEventListener('click', () => {
    const delay = nextQuestionDelayMs(currentPace(), false, true);
    announce(`Extra thinking time noted (about ${Math.round(delay / 1000)} seconds).`);
  });

  $('qset').addEventListener('change', () => {
    state.questionSetId = ($('qset') as HTMLSelectElement).value as QuestionSetId;
    state.questionIndex = 0;
    showQuestion();
  });

  $('read-aloud').addEventListener('change', () =>
    void persistSettings({ readAloud: ($('read-aloud') as HTMLInputElement).checked }),
  );

  document.querySelectorAll<HTMLInputElement>('input[name="tempo"]').forEach((input) => {
    input.addEventListener('change', () => void persistSettings({ pace: currentPace() }));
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
    const hidden = !video.hidden;
    video.hidden = hidden;
    $('toggle-preview').textContent = hidden ? 'Show preview' : 'Hide preview';
    $('toggle-preview').setAttribute('aria-expanded', String(!hidden));
  });

  $('breath-toggle').addEventListener('change', () => renderBreathingVisual(state.lastSignal));

  $('finish-session').addEventListener('click', () => void runUiAction('End session', () => finishSession()));

  $('resume-manual').addEventListener('click', () => {
    if (state.restStartedAt) {
      state.sessionRestMs += Date.now() - state.restStartedAt;
      state.restStartedAt = 0;
    }
    if (!state.practiceInitialized) startPracticeSession();
    enterManualPractice();
    showScreen(state.previousScreen === 'screen-baseline' ? 'screen-practice' : state.previousScreen);
  });

  $('resume-camera').addEventListener('click', () =>
    void runUiAction('Resume camera', async () => {
      if (state.restStartedAt) {
        state.sessionRestMs += Date.now() - state.restStartedAt;
        state.restStartedAt = 0;
      }
      if (await startCameraFlow()) {
        enterCameraPractice();
        setSignalBadge($('practice-signal-badge'), 'warming-up');
        showScreen(state.previousScreen === 'screen-baseline' ? 'screen-practice' : state.previousScreen);
      }
    }),
  );

  $('reflection').addEventListener('blur', () =>
    void runUiAction('Save reflection', () => persistSummaryReflection()),
  );

  $('new-session').addEventListener('click', () =>
    void runUiAction('New session', async () => {
      await persistSummaryReflection();
      await stopCameraFlow();
      ($('camera-consent') as HTMLInputElement).checked = false;
      ($('reflection') as HTMLTextAreaElement).value = '';
      state.practiceInitialized = false;
      syncConsentUi();
      showScreen('screen-consent');
    }),
  );

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', () => renderBreathingVisual(state.lastSignal));
  $('reduce-motion').addEventListener('change', (event) => {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
    void persistSettings({ preferReducedMotion: checked });
    renderBreathingVisual(state.lastSignal);
  });

  $('theme-dark').addEventListener('change', (event) => {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    void persistSettings({ preferDarkTheme: checked });
  });

  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    const action = button.dataset.action;
    if (action === 'stop-camera') {
      void runUiAction('Stop camera', async () => {
        const stopped = await stopCameraFlow();
        if (stopped) {
          ($('camera-consent') as HTMLInputElement).checked = false;
          await window.sela.setSessionConsent(false);
          syncConsentUi();
          if (state.screen === 'screen-practice') enterManualPractice();
          if (state.screen === 'screen-rest') $('resume-camera').hidden = true;
          if (state.screen === 'screen-baseline') {
            announce('Camera stopped. You can continue without camera or go back to setup.');
          }
        }
      });
    } else if (action === 'open-delete') {
      $('delete-error').hidden = true;
      ($('delete-dialog') as HTMLDialogElement).showModal();
      $('delete-cancel').focus();
    } else if (action === 'rest') {
      void runUiAction('Break', () => restScreen());
    } else if (action === 'manual') {
      void runUiAction('Manual mode', () => goManual());
    } else if (action === 'finish') {
      void runUiAction('Finish', () => finishSession());
    } else if (action === 'open-register') {
      void window.sela.openExternal(REGISTER_URL);
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      document.querySelector<HTMLElement>('[data-action="stop-camera"]')?.click();
    }
  });

  const dialog = $('delete-dialog') as HTMLDialogElement;
  let deleteTrigger: HTMLElement | null = null;
  $('delete-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (deleteTrigger?.isConnected) deleteTrigger.focus();
    deleteTrigger = null;
  });
  document.querySelectorAll('[data-action="open-delete"]').forEach((el) => {
    el.addEventListener('click', () => {
      deleteTrigger = el as HTMLElement;
    });
  });

  $('delete-confirm').addEventListener('click', () =>
    void runUiAction('Delete data', async () => {
      const confirmBtn = $('delete-confirm') as HTMLButtonElement;
      confirmBtn.disabled = true;
      ($('delete-cancel') as HTMLButtonElement).disabled = true;
      try {
        if (!(await stopCameraFlow())) throw new Error('Camera still stopping.');
        state.writeGeneration = await window.sela.deleteAllLocalData();
        await refreshBootstrap();
        resetAppAfterDelete();
        dialog.close();
        announce('Local data deleted.');
      } finally {
        confirmBtn.disabled = false;
        ($('delete-cancel') as HTMLButtonElement).disabled = false;
      }
    }),
  );
}

state.controller.onSignals(onSignal);

setInterval(() => {
  if (state.screen !== 'screen-practice' || state.manualOnly) return;
  const phase = state.controller.getCameraPhase();
  if (phase !== 'live' && phase !== 'simulated') return;
  if (!state.lastSignalAt || Date.now() - state.lastSignalAt < 15000) return;
  setSignalBadge($('practice-signal-badge'), 'low-signal');
  $('validation-hint-practice').textContent =
    'Signal has been quiet for a moment. Manual pacing controls still work.';
}, 5000);

void (async () => {
  wireUi();
  await runUiAction('Startup', async () => {
    await refreshBootstrap();
    showScreen('screen-consent');
  });
})();