/**
 * Low-bandwidth capture tuned for SmartSpectra's renderer path (RGBA + IPC per frame).
 * Smaller frames reduce drawImage/getImageData + postMessage cost on modest laptops.
 */
/** Chromium/Electron video constraint including resizeMode (not in all TS DOM libs). */
export interface SelaLiveVideoConstraints extends MediaTrackConstraints {
  resizeMode?: 'none' | 'crop-and-scale';
}

export const SELA_LIVE_VIDEO_CONSTRAINTS: SelaLiveVideoConstraints = {
  width: { ideal: 424, max: 640 },
  height: { ideal: 240, max: 360 },
  frameRate: { ideal: 30, max: 30 },
  facingMode: 'user',
  resizeMode: 'none',
};