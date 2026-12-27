/** Lightweight live-camera constraints tuned for stable SmartSpectra throughput (≥25 fps). */
export const SELA_LIVE_VIDEO_CONSTRAINTS = {
  width: { ideal: 640, max: 1280 },
  height: { ideal: 480, max: 720 },
  frameRate: { ideal: 30, min: 25 },
  facingMode: 'user',
} as const;