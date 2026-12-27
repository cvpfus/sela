import {
  ProcessingStatus,
  SmartSpectraErrorCode,
  SmartSpectraSDK,
  ValidationCode,
  type ProcessingStatusValue,
  type ValidationCodeValue,
  type SmartSpectraErrorCodeValue,
} from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { SELA_LIVE_VIDEO_CONSTRAINTS } from '../shared/camera-constraints.js';
import {
  acceptStableMeasurement,
  acceptStableChestValue,
  isValidationAcceptable,
  lastArrayValue,
  SELA_REQUESTED_METRICS,
  updateTalkingLatch,
  validationLabel,
} from '../shared/metrics.js';
import { simulatedTickAt } from '../shared/simulated.js';
import { attachStreamToVisiblePreview, clearAllPreviewVideos } from './live-preview.js';
import { SdkThroughputMeter } from './sdk-throughput-meter.js';

export type CameraPhase = 'off' | 'starting' | 'live' | 'simulated' | 'stopping' | 'error';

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
  cameraPhase: CameraPhase;
  lastSdkError: string | null;
  sdkErrorCode: SmartSpectraErrorCodeValue | null;
  /** Frames per second delivered into SmartSpectra (renderer→main), rolling 1s window. */
  sdkDeliveryFps: number;
}

export type SignalListener = (snapshot: SignalSnapshot) => void;

export class SessionController {
  private sdk: SmartSpectraSDK | null = null;
  private listener: SignalListener | null = null;
  private sessionStartMs: number | null = null;
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private lastValidationCode: ValidationCodeValue | null = null;
  private lastValidationHint = 'Waiting for camera signal…';
  private processingStatus: ProcessingStatusValue = ProcessingStatus.kIdle;
  private apiKey = '';
  private cameraPhase: CameraPhase = 'off';
  private talkingLatched = false;
  private lastSdkError: string | null = null;
  private sdkErrorCode: SmartSpectraErrorCodeValue | null = null;
  private opChain: Promise<void> = Promise.resolve();
  /** Bumps on every stop or superseding start — stale async work must bail out. */
  private generation = 0;
  /** Host-owned stream passed to the SDK via useMediaStream (lighter than SDK 1280×720 default). */
  private liveStream: MediaStream | null = null;
  private lowCpuPreview = false;
  private throughput = new SdkThroughputMeter();

  onSignals(cb: SignalListener): void {
    this.listener = cb;
  }

  getCameraPhase(): CameraPhase {
    return this.cameraPhase;
  }

  getLiveStream(): MediaStream | null {
    return this.liveStream;
  }

  isCameraActive(): boolean {
    return this.cameraPhase === 'live' || this.cameraPhase === 'simulated' || this.cameraPhase === 'starting';
  }

  isSimulated(): boolean {
    return this.cameraPhase === 'simulated';
  }

  clearSecrets(): void {
    this.apiKey = '';
  }

  /** Re-bind preview when the active screen changes (one visible decoder). */
  setLowCpuPreview(enabled: boolean): void {
    this.lowCpuPreview = enabled;
    if (this.liveStream && this.cameraPhase !== 'off' && this.cameraPhase !== 'simulated') {
      this.refreshPreviewAttachment();
    }
  }

  isLowCpuPreview(): boolean {
    return this.lowCpuPreview;
  }

  refreshPreviewAttachment(): HTMLVideoElement | null {
    if (!this.liveStream || this.cameraPhase === 'off' || this.cameraPhase === 'simulated') {
      return null;
    }
    return attachStreamToVisiblePreview(this.liveStream, { lowCpuPreview: this.lowCpuPreview });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opChain.then(fn);
    this.opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async startLive(apiKey: string): Promise<void> {
    return this.enqueue(() => this.startLiveInternal(apiKey));
  }

  async startSimulated(): Promise<void> {
    return this.enqueue(() => this.startSimulatedInternal());
  }

  async stop(): Promise<void> {
    return this.enqueue(() => this.stopInternal());
  }

  private releaseLiveStream(): void {
    if (this.liveStream) {
      for (const track of this.liveStream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      this.liveStream = null;
    }
    clearAllPreviewVideos();
  }

  private async destroySdk(sdk: SmartSpectraSDK): Promise<void> {
    try {
      await sdk.stop();
    } catch (err) {
      console.error('[sela] sdk.stop failed', err);
    }
    try {
      await sdk.destroy();
    } catch (err) {
      console.error('[sela] sdk.destroy failed', err);
      throw new Error('Camera could not be fully stopped.');
    }
  }

  private resetSignalState(): void {
    this.lastValidationCode = null;
    this.lastValidationHint = 'Waiting for camera signal…';
    this.processingStatus = ProcessingStatus.kIdle;
    this.talkingLatched = false;
    this.lastSdkError = null;
    this.sdkErrorCode = null;
    this.sessionStartMs = null;
  }

  private async stopInternal(): Promise<void> {
    this.generation += 1;
    const prevPhase = this.cameraPhase;
    if (prevPhase !== 'off') this.cameraPhase = 'stopping';
    this.emitPartial({ cameraPhase: this.cameraPhase });

    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }

    const sdk = this.sdk;
    this.sdk = null;
    let shutdownError: Error | null = null;
    if (sdk) {
      try {
        await this.destroySdk(sdk);
      } catch (err) {
        shutdownError = err instanceof Error ? err : new Error(String(err));
        this.cameraPhase = 'error';
        this.lastSdkError = shutdownError.message;
      }
    }

    this.releaseLiveStream();
    this.throughput.reset();

    if (!shutdownError) this.cameraPhase = 'off';
    this.resetSignalState();
    this.cameraPhase = shutdownError ? 'error' : 'off';
    this.emitSnapshot();
    if (shutdownError) throw shutdownError;
  }

  private async acquireLiveStream(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API unavailable in this window.');
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { ...SELA_LIVE_VIDEO_CONSTRAINTS },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      throw new Error(
        `Could not open camera${name ? ` (${name})` : ''}. Check permission and that no other app is using it.`,
      );
    }
  }

  private async startSimulatedInternal(): Promise<void> {
    await this.stopInternal().catch(() => {
      /* ensure clean slate */
    });
    const gen = this.generation;
    this.cameraPhase = 'simulated';
    this.sessionStartMs = Date.now();
    if (this.simTimer) clearInterval(this.simTimer);
    this.simTimer = setInterval(() => {
      if (gen !== this.generation) return;
      this.emitSimulated();
    }, 500);
    this.emitSimulated();
  }

  private async startLiveInternal(apiKey: string): Promise<void> {
    await this.stopInternal().catch(() => undefined);
    const gen = ++this.generation;
    this.apiKey = apiKey;
    this.cameraPhase = 'starting';
    this.sessionStartMs = Date.now();
    this.emitSnapshot();

    if (!this.apiKey) throw new Error('API key required for live camera mode.');

    const stream = await this.acquireLiveStream();
    this.liveStream = stream;

    const sdk = new SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: [...SELA_REQUESTED_METRICS],
      enableTelemetry: false,
      enableAccumulatedOutput: false,
    });
    this.sdk = sdk;
    sdk.useMediaStream(stream);
    this.throughput.reset();
    attachStreamToVisiblePreview(stream, { lowCpuPreview: this.lowCpuPreview });

    sdk.on('frameSentThrough', (sent) => {
      if (gen !== this.generation) return;
      this.throughput.recordFrameDelivered(sent);
      this.emitPartial({ sdkDeliveryFps: Math.round(this.throughput.getDeliveryFps()) });
    });

    sdk.on('processingStatus', (status) => {
      if (gen !== this.generation) return;
      this.processingStatus = status;
      if (status === ProcessingStatus.kError) {
        this.cameraPhase = 'error';
        this.lastSdkError = this.lastSdkError ?? 'Camera processing error';
      } else if (status === ProcessingStatus.kRunning) {
        this.cameraPhase = 'live';
      } else if (status === ProcessingStatus.kStarting) {
        this.cameraPhase = 'starting';
      }
      this.emitSnapshot();
    });

    sdk.on('validationStatus', (code, _ts, hint) => {
      if (gen !== this.generation) return;
      this.lastValidationCode = code;
      this.lastValidationHint = hint || validationLabel(code);
      this.emitSnapshot();
    });

    sdk.on('error', (code, message) => {
      if (gen !== this.generation) return;
      this.sdkErrorCode = code;
      this.lastSdkError = `${code}: ${message}`;
      this.cameraPhase = 'error';
      this.emitSnapshot();
    });

    sdk.on('metrics', (buf) => {
      if (gen !== this.generation) return;
      try {
        const decoded = decodeMetrics(buf);
        const validationOk = isValidationAcceptable(this.lastValidationCode);
        const pulseM = lastArrayValue(decoded.cardio?.pulseRate);
        const breathM = lastArrayValue(decoded.breathing?.rate);
        const chestM = lastArrayValue(decoded.breathing?.upperTrace);
        const talkingD = lastArrayValue(decoded.face?.talking);
        this.talkingLatched = updateTalkingLatch(this.talkingLatched, talkingD, validationOk);
        const talking = this.talkingLatched;
        this.emitPartial({
          pulseBpm: acceptStableMeasurement(pulseM, validationOk),
          breathingBrpm: talking ? null : acceptStableMeasurement(breathM, validationOk),
          chestValue: acceptStableChestValue(chestM, validationOk),
          talking,
        });
      } catch (err) {
        console.error('[sela] metrics decode failed', err);
      }
    });

    try {
      await sdk.start();
    } catch (err) {
      this.sdk = null;
      this.releaseLiveStream();
      try {
        await this.destroySdk(sdk);
      } catch {
        /* already failing */
      }
      if (gen !== this.generation) return;
      this.cameraPhase = 'error';
      this.lastSdkError = err instanceof Error ? err.message : String(err);
      this.emitSnapshot();
      throw err;
    }

    if (gen !== this.generation) {
      await this.destroySdk(sdk);
      this.sdk = null;
      this.releaseLiveStream();
      return;
    }
    this.cameraPhase = 'live';
    attachStreamToVisiblePreview(stream, { lowCpuPreview: this.lowCpuPreview });
    this.emitSnapshot();
  }

  private elapsed(): number {
    if (!this.sessionStartMs) return 0;
    return (Date.now() - this.sessionStartMs) / 1000;
  }

  private emitSnapshot(extra: Partial<SignalSnapshot> = {}): void {
    this.emitPartial(extra);
  }

  private emitPartial(extra: Partial<SignalSnapshot>): void {
    if (!this.listener) return;
    const validationOk = isValidationAcceptable(this.lastValidationCode);
    this.listener({
      pulseBpm: null,
      breathingBrpm: null,
      chestValue: null,
      talking: this.talkingLatched,
      validationCode: this.lastValidationCode ?? ValidationCode.kNoFaceFound,
      validationHint: this.lastValidationHint,
      validationOk,
      processingStatus: this.processingStatus,
      sessionElapsedSeconds: this.elapsed(),
      simulated: this.cameraPhase === 'simulated',
      cameraPhase: this.cameraPhase,
      lastSdkError: this.lastSdkError,
      sdkErrorCode: this.sdkErrorCode,
      sdkDeliveryFps: Math.round(this.throughput.getDeliveryFps()),
      ...extra,
    });
  }

  private emitSimulated(): void {
    const t = this.elapsed();
    const tick = simulatedTickAt(t);
    this.talkingLatched = tick.talking;
    this.emitPartial({
      pulseBpm: tick.pulseBpm,
      breathingBrpm: tick.talking ? null : tick.breathingBrpm,
      chestValue: Math.sin(tick.chestPhase * Math.PI * 2),
      talking: tick.talking,
      validationCode: ValidationCode.kOk,
      validationHint: 'Simulated signals (testing mode)',
      validationOk: true,
      simulated: true,
      cameraPhase: 'simulated',
      sdkErrorCode: null,
      sdkDeliveryFps: 0,
    });
  }
}

export { SmartSpectraErrorCode };