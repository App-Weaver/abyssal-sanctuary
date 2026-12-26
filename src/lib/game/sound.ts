let audioCtx: AudioContext | null = null;
let muted = false;
let comboStep = 0;
let lastActionAt = 0;

function getCtx(): AudioContext | null {
  if (muted || typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function setAudioMuted(next: boolean): void {
  muted = next;
}

export function isAudioMuted(): boolean {
  return muted;
}

export function triggerHaptic(pattern: number | number[] = 12): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported haptic errors
    }
  }
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = "sine",
  gainPeak = 0.08,
  endFreq?: number,
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Ascending pitch shift for rapid consecutive placements/upgrades */
function nextComboMultiplier(): number {
  const now = Date.now();
  if (now - lastActionAt < 4000) {
    comboStep = Math.min(8, comboStep + 1);
  } else {
    comboStep = 0;
  }
  lastActionAt = now;
  // +1.5 semitones per step
  return Math.pow(2, (comboStep * 1.5) / 12);
}

export function playBuildSound(): void {
  const mult = nextComboMultiplier();
  playTone(170 * mult, 0.14, "triangle", 0.09, 110 * mult);
  playTone(440 * mult, 0.18, "sine", 0.06, 580 * mult);
  triggerHaptic(14);
}

export function playUpgradeSound(): void {
  const mult = nextComboMultiplier();
  playTone(392 * mult, 0.14, "sine", 0.07, 523 * mult);
  setTimeout(() => playTone(587 * mult, 0.22, "triangle", 0.07, 784 * mult), 70);
  triggerHaptic([12, 30, 18]);
}

export function playExpandSound(): void {
  playTone(95, 0.45, "sine", 0.12, 55);
  setTimeout(() => playTone(330, 0.3, "triangle", 0.07, 660), 90);
  setTimeout(() => playTone(495, 0.35, "sine", 0.07, 880), 180);
  triggerHaptic([20, 40, 30]);
}

export function playTechSound(): void {
  playTone(523.25, 0.15, "sine", 0.07);
  setTimeout(() => playTone(659.25, 0.15, "sine", 0.07), 75);
  setTimeout(() => playTone(783.99, 0.26, "triangle", 0.08), 150);
  triggerHaptic([10, 25, 20]);
}

export function playSurgeSound(): void {
  playTone(220, 0.32, "sawtooth", 0.05, 660);
  triggerHaptic([15, 20, 25]);
}

export function playErrorSound(): void {
  playTone(160, 0.14, "sawtooth", 0.05, 110);
  triggerHaptic(8);
}

export function playDemolishSound(): void {
  playTone(200, 0.16, "triangle", 0.07, 85);
  triggerHaptic(10);
}
