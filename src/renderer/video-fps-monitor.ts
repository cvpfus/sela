export interface VideoStreamStats {
  width: number;
  height: number;
  fps: number;
}

type StatsListener = (stats: VideoStreamStats) => void;

/** Measures delivered preview frame rate via requestVideoFrameCallback (falls back to track settings only). */
export class VideoFpsMonitor {
  private video: HTMLVideoElement | null = null;
  private listener: StatsListener | null = null;
  private rvfcId = 0;
  private windowStart = 0;
  private framesInWindow = 0;
  private lastFps = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(video: HTMLVideoElement | null, listener: StatsListener): void {
    this.stop();
    if (!video) return;
    this.video = video;
    this.listener = listener;
    this.emitFromTrack();
    this.timer = setInterval(() => this.emitFromTrack(), 2000);

    const rvfc = video.requestVideoFrameCallback;
    if (typeof rvfc === 'function') {
      const onFrame: VideoFrameRequestCallback = () => {
        if (!this.video) return;
        const now = performance.now();
        if (!this.windowStart) this.windowStart = now;
        this.framesInWindow += 1;
        if (now - this.windowStart >= 1000) {
          this.lastFps = this.framesInWindow / ((now - this.windowStart) / 1000);
          this.framesInWindow = 0;
          this.windowStart = now;
          this.emitFromTrack();
        }
        this.rvfcId = rvfc.call(this.video, onFrame);
      };
      this.rvfcId = rvfc.call(video, onFrame);
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.video && this.rvfcId) {
      const cancel = this.video.cancelVideoFrameCallback;
      if (typeof cancel === 'function') {
        try {
          cancel.call(this.video, this.rvfcId);
        } catch {
          /* ignore */
        }
      }
    }
    this.rvfcId = 0;
    this.video = null;
    this.listener = null;
    this.windowStart = 0;
    this.framesInWindow = 0;
    this.lastFps = 0;
  }

  private emitFromTrack(): void {
    if (!this.listener || !this.video) return;
    const track = this.video.srcObject instanceof MediaStream ? this.video.srcObject.getVideoTracks()[0] : null;
    const settings = track?.getSettings?.() ?? {};
    const width = settings.width ?? this.video.videoWidth ?? 0;
    const height = settings.height ?? this.video.videoHeight ?? 0;
    this.listener({ width, height, fps: Math.round(this.lastFps) });
  }
}