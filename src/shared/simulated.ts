/** Deterministic simulated vitals for explicit testing / no-camera fallback. */
export interface SimulatedTick {
  pulseBpm: number;
  breathingBrpm: number;
  chestPhase: number;
  talking: boolean;
}

export function simulatedTickAt(elapsedSeconds: number): SimulatedTick {
  let pulseBpm = 72 + Math.sin(elapsedSeconds / 8) * 4;
  /** Short modest spike so Simulated Signal Mode can exercise gentle pause cues in QA. */
  if (elapsedSeconds >= 20 && elapsedSeconds % 50 < 10) {
    pulseBpm = 82;
  }
  const breathingBrpm = 14 + Math.sin(elapsedSeconds / 12) * 1.5;
  const chestPhase = (elapsedSeconds % 4) / 4;
  const talking = elapsedSeconds % 30 > 22 && elapsedSeconds % 30 < 28;
  return {
    pulseBpm,
    breathingBrpm,
    chestPhase,
    talking,
  };
}

export function shouldOfferSimulatedMode(hasApiKey: boolean, cameraBlocked: boolean): boolean {
  return !hasApiKey || cameraBlocked;
}