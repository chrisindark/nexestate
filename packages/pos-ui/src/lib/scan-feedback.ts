let sharedAudioCtx: AudioContext | null = null;

/**
 * Plays a short, zero-asset POS beep using Web Audio API and triggers haptic vibration on mobile.
 */
export function playScanFeedback(kind: 'success' | 'error' = 'success'): void {
  if (typeof window === 'undefined') return;

  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'success' ? 50 : [40, 40, 40]);
    }
  } catch {
    // Ignore unsupported vibration
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }

    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = kind === 'success' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(
      kind === 'success' ? 1480 : 320,
      sharedAudioCtx.currentTime,
    );

    gain.gain.setValueAtTime(0.08, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      sharedAudioCtx.currentTime + (kind === 'success' ? 0.09 : 0.18),
    );

    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + (kind === 'success' ? 0.095 : 0.19));
  } catch {
    // Ignore audio context restrictions
  }
}
