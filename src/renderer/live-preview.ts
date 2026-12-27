/** Attach the live MediaStream to exactly one visible preview (avoids decoding on hidden <video>s). */
export function attachStreamToVisiblePreview(
  stream: MediaStream | null,
  options?: { lowCpuPreview?: boolean },
): HTMLVideoElement | null {
  if (typeof document === 'undefined') return null;

  document.querySelectorAll<HTMLVideoElement>('video[data-live-preview]').forEach((video) => {
    video.srcObject = null;
    if (video.id === 'setup-preview') {
      video.hidden = true;
    }
  });

  document.querySelectorAll<HTMLElement>('[data-low-cpu-preview]').forEach((el) => {
    el.hidden = !options?.lowCpuPreview || !stream;
  });

  const empty = document.getElementById('setup-preview-empty');
  if (empty) {
    if (options?.lowCpuPreview && stream) {
      empty.hidden = false;
      empty.textContent = 'Preview hidden (Low-CPU mode). Camera stays on for measurement.';
    } else {
      empty.hidden = stream != null;
      if (!stream) empty.textContent = 'Camera not active';
    }
  }

  if (!stream || options?.lowCpuPreview) return null;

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
  document.querySelectorAll<HTMLElement>('[data-low-cpu-preview]').forEach((el) => {
    el.hidden = true;
  });
  const empty = document.getElementById('setup-preview-empty');
  if (empty) {
    empty.hidden = false;
    empty.textContent = 'Camera not active';
  }
}