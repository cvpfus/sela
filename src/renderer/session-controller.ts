import {
  ProcessingStatus,
  SmartSpectraSDK,
  ValidationCode,
  type ProcessingStatusValue,
  type ValidationCodeValue,
} from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import {
  acceptStableMeasurement,
  isValidationAcceptable,
  isTalkingStable,
  lastArrayValue,
  SELA_REQUESTED_METRICS,
  validationLabel,
} from '../shared/metrics.js';
import { simulatedTickAt } from '../shared/simulated.js';

export interface SignalSnapshot {
  pulseBpm: number | null;
  breathingBrpm: number | null;
  chestValue: number | null;
  talking: boolean;
  validationCode: number;
  validationHint: string;
  validationOk: boolean;
  processingStatus: number;
  sessionElapsedSeconds: number;
  simulated: boolean;
}

export type SignalListener = (snapshot: SignalSnapshot) => void;

export class SessionController {
  private sdk: SmartSpectraSDK | null = null;
  private listener: SignalListener | null = null;
  private sessionStartMs: number | null = null;
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private lastValidationCode: ValidationCodeValue = ValidationCode.kOk;
  private lastValidationHint = '';
  private processingStatus: ProcessingStatusValue = ProcessingStatus.kIdle;
  private apiKey = '';
  private useSimulated = false;
  private cameraActive = false;

  onSignals(cb: SignalListener): void {
    this.listener = cb;
  }

  isCameraActive(): boolean {
    return this.cameraActive;
  }

  async startLive(apiKey: string): Promise<void> {
    this.useSimulated = false;
    this.apiKey = apiKey;
    await this.startSdk();
  }

  async startSimulated(): Promise<void> {
    this.useSimulated = true;
    this.cameraActive = true;
    this.sessionStartMs = Date.now();
    if (this.simTimer) clearInterval(this.simTimer);
    this.simTimer = setInterval(() => this.emitSimulated(), 500);
    this.emitSimulated();
  }

  async stop(): Promise<void> {
    this.cameraActive = false;
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    if (this.sdk) {
      try {
        await this.sdk.stop();
      } catch {
        /* ignore */
      }
      try {
        this.sdk.destroy();
      } catch {
        /* ignore */
      }
      this.sdk = null;
    }
    this.sessionStartMs = null;
    this.emitIdle();
  }

  private elapsed(): number {
    if (!this.sessionStartMs) return 0;
    return (Date.now() - this.sessionStartMs) / 1000;
  }

  private emit(snapshot: Partial<SignalSnapshot>): void {
    if (!this.listener) return;
    const validationOk = isValidationAcceptable(this.lastValidationCode);
    this.listener({
      pulseBpm: null,
      breathingBrpm: null,
      chestValue: null,
      talking: false,
      validationCode: this.lastValidationCode,
      validationHint: this.lastValidationHint,
      validationOk,
      processingStatus: this.processingStatus,
      sessionElapsedSeconds: this.elapsed(),
      simulated: this.useSimulated,
      ...snapshot,
    });
  }

  private emitIdle(): void {
    this.emit({
      pulseBpm: null,
      breathingBrpm: null,
      chestValue: null,
      talking: false,
    });
  }

  private emitSimulated(): void {
    const t = this.elapsed();
    const tick = simulatedTickAt(t);
    this.emit({
      pulseBpm: tick.pulseBpm,
      breathingBrpm: tick.breathingBrpm,
      chestValue: Math.sin(tick.chestPhase * Math.PI * 2),
      talking: tick.talking,
      validationCode: ValidationCode.kOk,
      validationHint: 'Simulated signals (testing mode)',
      validationOk: true,
    });
  }

  private async startSdk(): Promise<void> {
    if (!this.apiKey) {
      throw new Error('API key required for live camera mode.');
    }
    if (this.sdk) {
      await this.stop();
    }
    this.sessionStartMs = Date.now();

    this.sdk = new SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: [...SELA_REQUESTED_METRICS],
      enableTelemetry: false,
      enableAccumulatedOutput: false,
    });

    this.sdk.on('processingStatus', (status) => {
      this.processingStatus = status;
      this.cameraActive =
        status === ProcessingStatus.kRunning || status === ProcessingStatus.kStarting;
    });

    this.sdk.on('validationStatus', (code, _ts, hint) => {
      this.lastValidationCode = code;
      this.lastValidationHint = hint || validationLabel(code);
    });

    this.sdk.on('metrics', (buf) => {
      try {
        const decoded = decodeMetrics(buf);
        const validationOk = isValidationAcceptable(this.lastValidationCode);
        const pulseM = lastArrayValue(decoded.cardio?.pulseRate);
        const breathM = lastArrayValue(decoded.breathing?.rate);
        const chestM = lastArrayValue(decoded.breathing?.upperTrace);
        const talkingD = lastArrayValue(decoded.face?.talking);
        const talking = isTalkingStable(talkingD, validationOk);
        this.emit({
          pulseBpm: acceptStableMeasurement(pulseM, validationOk),
          breathingBrpm: talking
            ? null
            : acceptStableMeasurement(breathM, validationOk),
          chestValue: chestM?.value ?? null,
          talking,
        });
      } catch (err) {
        console.error('[sela] metrics decode failed', err);
      }
    });

    this.sdk.on('streamAvailable', (stream: MediaStream) => {
      const video = document.getElementById('camera-preview') as HTMLVideoElement | null;
      if (video) {
        video.srcObject = stream;
        void video.play().catch(() => {});
      }
    });

    await this.sdk.start();
    this.cameraActive = true;
  }

}