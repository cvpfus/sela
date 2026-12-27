import type { CameraPhase } from './session-controller.js';

export type SignalState = 'warming-up' | 'stable' | 'low-signal' | 'paused';
export type CameraUiState = 'off' | 'starting' | 'active' | 'stopping' | 'error' | 'simulated';

const SIGNALS: Record<SignalState, { label: string; icon: string }> = {
  'warming-up': {
    label: 'Warming up signal',
    icon: '<path d="M7 3h10M7 21h10M8 3v4l4 5-4 5v4m8-18v4l-4 5 4 5v4"/>',
  },
  stable: {
    label: 'Signal stable',
    icon: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  },
  'low-signal': {
    label: 'Unclear signal · manual mode',
    icon: '<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><path d="M9 12h6"/>',
  },
  paused: {
    label: 'Measurement paused',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M10 8v8m4-8v8"/>',
  },
};

export function setSignalBadge(element: HTMLElement, state: SignalState, label?: string): void {
  const spec = SIGNALS[state];
  const labelText = label ?? spec.label;
  if (
    element.dataset.signal === state &&
    element.querySelector('span')?.textContent === labelText &&
    element.querySelector('svg')
  ) {
    return;
  }
  element.dataset.signal = state;
  const span = element.querySelector('span');
  if (span && element.querySelector('svg')) {
    span.textContent = labelText;
    return;
  }
  element.innerHTML = `<svg class="sela-icon" viewBox="0 0 24 24" aria-hidden="true">${spec.icon}</svg><span></span>`;
  const next = element.querySelector('span');
  if (next) next.textContent = labelText;
}

const CAMERA_LABELS: Record<CameraUiState, string> = {
  off: 'Camera off',
  starting: 'Starting camera…',
  active: 'Camera on',
  stopping: 'Stopping camera…',
  error: 'Check camera',
  simulated: 'Simulated signals',
};

export function phaseToCameraUi(phase: CameraPhase): CameraUiState {
  if (phase === 'simulated') return 'simulated';
  if (phase === 'live') return 'active';
  if (phase === 'off') return 'off';
  return phase;
}

export function renderCameraUi(state: CameraUiState): void {
  const dataState = state === 'simulated' ? 'active' : state;
  document.querySelectorAll<HTMLElement>('.sela-camera').forEach((el) => {
    el.dataset.camera = state === 'simulated' ? 'active' : dataState;
    const labelEl = el.querySelector('[data-camera-label]');
    if (labelEl) labelEl.textContent = CAMERA_LABELS[state];
    el.querySelector('[data-camera-slash]')?.remove();
    if (state === 'off') {
      const svg = el.querySelector('svg');
      if (svg) {
        const slash = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        slash.setAttribute('d', 'M3 3l18 18');
        slash.setAttribute('data-camera-slash', '');
        svg.append(slash);
      }
    }
  });
  const stopDisabled = state === 'off' || state === 'stopping';
  document.querySelectorAll<HTMLButtonElement>('[data-action="stop-camera"]').forEach((button) => {
    button.setAttribute('aria-disabled', String(stopDisabled));
  });
}

export function announce(message: string): void {
  const el = document.getElementById('announcer');
  if (!el) return;
  el.textContent = '';
  requestAnimationFrame(() => {
    el.textContent = message;
  });
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}