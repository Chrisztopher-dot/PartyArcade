import type { Language } from '../types';
import { soundManager } from './soundManager';

const TTS_ENABLED_KEY = 'partyarcade:tts';

export type SpeechLocale = 'sv-SE' | 'en-US';
type SpeechStateListener = (enabled: boolean) => void;

export interface SpeakOptions {
  /** Cancel any in-flight utterance before speaking (default: true). */
  interrupt?: boolean;
  /** Speech rate between 0.5 and 2 (default: 1.0). */
  rate?: number;
  /** Speech pitch between 0 and 2 (default: 1.0). */
  pitch?: number;
}

/** Maps PartyArcade language codes to BCP-47 Web Speech locales. */
export function languageToSpeechLocale(lang: Language): SpeechLocale {
  return lang === 'sv' ? 'sv-SE' : 'en-US';
}

/** Checks safely whether the current environment supports Web Speech synthesis. */
export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.speechSynthesis?.cancel === 'function' &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/**
 * Picks the best matching voice for the target locale when voices are available.
 * Prefers an exact BCP-47 match (e.g. `sv-SE`), then falls back to the language prefix (`sv`).
 */
export function pickMatchingVoice(
  voices: SpeechSynthesisVoice[],
  locale: SpeechLocale
): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) return undefined;
  const target = locale.toLowerCase();
  const prefix = target.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === target) ??
    voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith(`${prefix}-`)) ??
    voices.find((v) => v.lang.toLowerCase() === prefix)
  );
}

/**
 * Zero-cost Text-to-Speech manager built on the browser's native Web Speech API.
 * - Disabled by default (opt-in from Host/TV mode).
 * - Automatically stays silent and cancels active speech when global Mute is toggled on.
 * - Degrades gracefully when `window.speechSynthesis` is unavailable.
 */
export class SpeechManager {
  private enabled = false;
  private listeners = new Set<SpeechStateListener>();
  private unsubMute: (() => void) | null = null;

  constructor(private readonly deps: {
    isMuted?: () => boolean;
    subscribeMute?: (cb: (muted: boolean) => void) => () => void;
    isSupported?: () => boolean;
    getSynth?: () => SpeechSynthesis | null;
    createUtterance?: (text: string) => SpeechSynthesisUtterance;
  } = {}) {
    try {
      this.enabled = localStorage.getItem(TTS_ENABLED_KEY) === 'true';
    } catch {
      this.enabled = false;
    }

    const subscribeMute = this.deps.subscribeMute ?? ((cb) => soundManager.subscribeMute(cb));
    this.unsubMute = subscribeMute((muted) => {
      if (muted) {
        this.cancel();
      }
    });
  }

  isSupported(): boolean {
    if (this.deps.isSupported) return this.deps.isSupported();
    return isSpeechSupported();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isActive(): boolean {
    const muted = this.deps.isMuted ? this.deps.isMuted() : soundManager.isMuted();
    return this.isSupported() && this.enabled && !muted;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.enabled === next) return;
    this.enabled = next;
    try {
      localStorage.setItem(TTS_ENABLED_KEY, String(next));
    } catch {
      // ignore storage errors
    }
    if (!next) {
      this.cancel();
    }
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  toggleEnabled(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  subscribe(listener: SpeechStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private getSynth(): SpeechSynthesis | null {
    if (this.deps.getSynth) return this.deps.getSynth();
    if (!isSpeechSupported()) return null;
    return window.speechSynthesis;
  }

  cancel(): void {
    const synth = this.getSynth();
    if (!synth) return;
    try {
      synth.cancel();
    } catch {
      // ignore browser speech synthesis errors
    }
  }

  speak(text: string, language: Language, options: SpeakOptions = {}): boolean {
    if (!this.isActive()) return false;
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return false;

    const synth = this.getSynth();
    if (!synth) return false;

    try {
      if (options.interrupt !== false) {
        synth.cancel();
      }
      const locale = languageToSpeechLocale(language);
      const utterance = this.deps.createUtterance
        ? this.deps.createUtterance(cleaned)
        : new window.SpeechSynthesisUtterance(cleaned);

      utterance.lang = locale;
      utterance.rate = Math.min(2, Math.max(0.5, options.rate ?? 1.0));
      utterance.pitch = Math.min(2, Math.max(0, options.pitch ?? 1.0));

      const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
      const voice = pickMatchingVoice(voices, locale);
      if (voice) {
        utterance.voice = voice;
      }

      synth.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  destroy(): void {
    this.cancel();
    if (this.unsubMute) {
      this.unsubMute();
      this.unsubMute = null;
    }
    this.listeners.clear();
  }
}

export const speechManager = new SpeechManager();
