/** Rolling SDK frame delivery rate from `frameSentThrough(sent === true)` events. */
export class SdkThroughputMeter {
  private windowStartMs: number | null = null;
  private framesInWindow = 0;
  private deliveryFps = 0;

  constructor(private readonly nowMs: () => number = () => performance.now()) {}

  recordFrameDelivered(sent: boolean): void {
    if (!sent) return;
    const now = this.nowMs();
    if (this.windowStartMs === null) this.windowStartMs = now;
    this.framesInWindow += 1;
    const elapsed = now - this.windowStartMs;
    if (elapsed >= 1000) {
      this.deliveryFps = this.framesInWindow / (elapsed / 1000);
      this.framesInWindow = 0;
      this.windowStartMs = now;
    }
  }

  getDeliveryFps(): number {
    return this.deliveryFps;
  }

  reset(): void {
    this.windowStartMs = null;
    this.framesInWindow = 0;
    this.deliveryFps = 0;
  }
}