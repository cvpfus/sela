/** Attach the live MediaStream to exactly one visible preview (avoids decoding on hidden <video>s). */
export function attachStreamToVisiblePreview(stream: MediaStream | null): HTMLVideoElement | null {
  if (typeof document === 'undefined') return null;

  document.querySelectorAll<HTMLVideoElement>('video[data-live-preview]').forEach((video) => {
    video.srcObject = null;
    if (video.id === 'setup-preview') {
      video.hidden = true;
    }
  });

  const empty = document.getElementById('setup-preview-empty');
  if (empty) empty.hidden = stream != null;

  if (!stream) return null;

  const screenOrder = ['screen-consent', 'screen-baseline', 'screen-practice'] as const;
  for (const screenId of screenOrder) {
    const section = document.getElementById(screenId);
    if (!section || section.hidden) continue;
    const video = section.querySelector<HTMLVideoElement>('video[data-live-preview]');
    if (!video) continue;
    video.srcObject = stream;
    if (video.id === 'setup-preview') video.hidden = false;
    void video.play().catch(() => {});
    return video;
  }
  return null;
}

export function clearAllPreviewVideos(): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll<HTMLVideoElement>('video[data-live-preview]').forEach((video) => {
    video.srcObject = null;
  });
  const empty = document.getElementById('setup-preview-empty');
  if (empty) empty.hidden = false;
}