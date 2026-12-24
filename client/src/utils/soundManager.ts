const MUTE_KEY = 'partyarcade:muted';

/**
 * Reusable Web Audio API synthesizer for UI & arcade feedback.
 * Zero external audio assets required — works completely offline!
 */
type MuteListener = (muted: boolean) => void;

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private muteListeners = new Set<MuteListener>();

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === 'true';
    } catch {
      this.muted = false;
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  isMuted(): boolean {
    return this.muted;
  }

  subscribeMute(listener: MuteListener): () => void {
    this.muteListeners.add(listener);
    return () => {
      this.muteListeners.delete(listener);
    };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, String(muted));
    } catch {
      // ignore
    }
    for (const listener of this.muteListeners) {
      listener(muted);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, delay = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);

    gain.gain.setValueAtTime(0.001, ctx.currentTime + delay);
    gain.gain.linearRampToValueAtTime(gainVal, ctx.currentTime + delay + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + delay);
    osc.stop(ctx.currentTime + delay + duration + 0.02);
  }

  click(): void {
    this.tone(520, 0.06, 'triangle', 0.05);
  }

  pop(): void {
    this.tone(680, 0.07, 'sine', 0.07);
  }

  correct(): void {
    this.tone(523.25, 0.12, 'triangle', 0.09, 0);
    this.tone(659.25, 0.12, 'triangle', 0.09, 0.08);
    this.tone(783.99, 0.2, 'triangle', 0.1, 0.16);
  }

  wrong(): void {
    this.tone(220, 0.16, 'sawtooth', 0.06, 0);
    this.tone(175, 0.22, 'sawtooth', 0.06, 0.12);
  }

  merge(): void {
    this.tone(440, 0.08, 'sine', 0.07, 0);
    this.tone(660, 0.09, 'sine', 0.06, 0.04);
  }

  combo(level: number): void {
    const base = Math.min(440 + level * 45, 1100);
    this.tone(base, 0.09, 'triangle', 0.08);
  }

  fanfare(): void {
    this.tone(523.25, 0.14, 'triangle', 0.09, 0);
    this.tone(659.25, 0.14, 'triangle', 0.09, 0.1);
    this.tone(783.99, 0.14, 'triangle', 0.09, 0.2);
    this.tone(1046.5, 0.35, 'triangle', 0.1, 0.3);
  }
}

export const soundManager = new SoundManager();
