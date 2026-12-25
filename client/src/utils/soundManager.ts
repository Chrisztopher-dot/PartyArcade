const MUTE_KEY = 'partyarcade:muted';

/**
 * Reusable Web Audio API synthesizer for UI, arcade, and PartyBox TV Game Show feedback.
 * Zero external audio assets required — works completely offline!
 */
type MuteListener = (muted: boolean) => void;

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private muteListeners = new Set<MuteListener>();
  private pendingTimers = new Set<number>();
  private activeNodes = new Set<AudioNode & { stop?: (when?: number) => void }>();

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
    if (muted) {
      this.cancelShowCues();
    }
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

  /** Stop any queued or currently ringing game-show cues (e.g. on mute or unmount). */
  cancelShowCues(): void {
    for (const id of this.pendingTimers) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(id);
      }
    }
    this.pendingTimers.clear();
    for (const node of this.activeNodes) {
      try {
        node.stop?.();
      } catch {
        // already stopped
      }
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes.clear();
  }

  private trackNode<T extends OscillatorNode | AudioBufferSourceNode>(node: T): T {
    this.activeNodes.add(node);
    const prevEnded = node.onended;
    node.onended = (ev) => {
      this.activeNodes.delete(node);
      if (typeof prevEnded === 'function') {
        prevEnded.call(node, ev);
      }
    };
    return node;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainVal = 0.08,
    delay = 0,
    trackAsShowCue = false
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startAt = ctx.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);

    gain.gain.setValueAtTime(0.001, startAt);
    gain.gain.linearRampToValueAtTime(gainVal, startAt + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    if (trackAsShowCue) {
      this.trackNode(osc);
    }
    osc.start(startAt);
    osc.stop(startAt + duration + 0.02);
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

  // --- PartyBox TV / Game Show Audio Pack (Host-only playback) ---

  /**
   * Escalating game-show tension tick for the final 5 seconds of a timed round.
   */
  tensionTick(secondsLeft: number): void {
    const clamped = Math.max(1, Math.min(5, Math.round(secondsLeft)));
    const urgency = 6 - clamped; // 1..5
    const freq = 660 + urgency * 95;
    const gainVal = 0.055 + urgency * 0.01;
    // Crisp percussive woodblock-like tick
    this.tone(freq, 0.055, 'triangle', gainVal, 0, true);
    this.tone(freq * 1.5, 0.03, 'sine', gainVal * 0.45, 0.004, true);
    if (clamped === 1) {
      // Subtle double pulse on the final second
      this.tone(freq * 1.12, 0.075, 'triangle', gainVal, 0.14, true);
    }
  }

  /**
   * Procedural snare-like drumroll using Web Audio filtered noise bursts.
   */
  drumroll(durationMs = 680): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const clampedMs = Math.max(250, Math.min(1800, durationMs));
    const sampleRate = ctx.sampleRate || 44100;
    const frameCount = Math.max(1, Math.floor((sampleRate * 0.045)));
    const noiseBuffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const hitSpacingSec = 0.055;
    const totalSec = clampedMs / 1000;
    const hitCount = Math.max(4, Math.floor(totalSec / hitSpacingSec));

    for (let i = 0; i < hitCount; i++) {
      const progress = i / Math.max(1, hitCount - 1);
      const startAt = ctx.currentTime + i * hitSpacingSec;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900 + progress * 900, startAt);
      filter.Q.setValueAtTime(1.6, startAt);

      const gain = ctx.createGain();
      const peak = 0.025 + progress * 0.055;
      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.042);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      this.trackNode(src);
      src.start(startAt);
      src.stop(startAt + 0.045);
    }

    // Subtle rising low tom bed for extra TV-show drama
    this.tone(110, totalSec * 0.9, 'sine', 0.04, 0, true);
  }

  /**
   * Bright game-show chime played when revealing votes or trivia answers.
   */
  revealChime(): void {
    this.tone(523.25, 0.24, 'triangle', 0.085, 0, true);
    this.tone(659.25, 0.24, 'triangle', 0.075, 0.045, true);
    this.tone(783.99, 0.28, 'triangle', 0.08, 0.09, true);
    this.tone(1046.5, 0.42, 'sine', 0.09, 0.14, true);
  }

  /**
   * Short drumroll leading straight into the reveal chime.
   * Respects mute & cancels cleanly on unmount/mute.
   */
  drumrollReveal(rollMs = 560): void {
    if (this.muted || typeof window === 'undefined') return;
    this.drumroll(rollMs);
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      if (!this.muted) {
        this.revealChime();
      }
    }, rollMs);
    this.pendingTimers.add(id);
  }

  /**
   * Triumphant fanfare sting for Tournament Podium and MVP Awards.
   */
  podiumFanfare(): void {
    // Rising brassy arpeggio
    this.tone(392.0, 0.13, 'triangle', 0.085, 0, true);
    this.tone(523.25, 0.13, 'triangle', 0.09, 0.11, true);
    this.tone(659.25, 0.13, 'triangle', 0.095, 0.22, true);
    this.tone(783.99, 0.22, 'sawtooth', 0.045, 0.33, true);
    this.tone(783.99, 0.22, 'triangle', 0.1, 0.33, true);
    // Warm resolving major chord + sparkle
    this.tone(523.25, 0.65, 'triangle', 0.075, 0.56, true);
    this.tone(659.25, 0.65, 'triangle', 0.07, 0.56, true);
    this.tone(783.99, 0.65, 'triangle', 0.075, 0.56, true);
    this.tone(1046.5, 0.72, 'triangle', 0.105, 0.56, true);
    this.tone(1318.5, 0.48, 'sine', 0.05, 0.68, true);
  }

  /** Host-only bomb tick whose pitch/intensity scales with fuse heat. */
  bombTick(heat: 'calm' | 'warm' | 'hot'): void {
    const freq = heat === 'hot' ? 1180 : heat === 'warm' ? 880 : 620;
    const gainVal = heat === 'hot' ? 0.085 : heat === 'warm' ? 0.065 : 0.045;
    this.tone(freq, 0.045, 'square', gainVal * 0.6, 0, true);
    this.tone(freq * 0.5, 0.05, 'triangle', gainVal, 0, true);
  }

  bombPass(): void {
    this.tone(420, 0.08, 'triangle', 0.08, 0);
    this.tone(740, 0.11, 'triangle', 0.09, 0.05);
  }

  bombExplosion(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const sampleRate = ctx.sampleRate || 44100;
    const len = Math.floor(sampleRate * 0.55);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.18));
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.52);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    this.trackNode(src);
    src.start(ctx.currentTime);
    src.stop(ctx.currentTime + 0.55);
    this.tone(95, 0.35, 'sawtooth', 0.09, 0, true);
  }
}

export const soundManager = new SoundManager();
