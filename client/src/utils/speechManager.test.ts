import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  languageToSpeechLocale,
  pickMatchingVoice,
  SpeechManager,
} from './speechManager';

const mockStorage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    get length() {
      return mockStorage.size;
    },
    key: (i: number) => Array.from(mockStorage.keys())[i] ?? null,
    getItem: (k: string) => mockStorage.get(k) ?? null,
    setItem: (k: string, v: string) => mockStorage.set(k, v),
    removeItem: (k: string) => mockStorage.delete(k),
    clear: () => mockStorage.clear(),
  },
  configurable: true,
});

function createFakeVoice(lang: string, name: string): SpeechSynthesisVoice {
  return {
    lang,
    name,
    default: false,
    localService: true,
    voiceURI: name,
  } as SpeechSynthesisVoice;
}

function createFakeSynth(voices: SpeechSynthesisVoice[] = []) {
  return {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: vi.fn(() => voices),
  } as unknown as SpeechSynthesis;
}

describe('speechManager helpers', () => {
  it('maps app languages to Web Speech BCP-47 locales', () => {
    expect(languageToSpeechLocale('sv')).toBe('sv-SE');
    expect(languageToSpeechLocale('en')).toBe('en-US');
  });

  it('picks exact locale voice first, then language prefix, then undefined', () => {
    const svRegional = createFakeVoice('sv_FI', 'Finnish-Swedish');
    const svExact = createFakeVoice('sv-SE', 'Alva');
    const enGeneric = createFakeVoice('en', 'English');
    expect(pickMatchingVoice([svRegional, svExact, enGeneric], 'sv-SE')).toBe(svExact);
    expect(pickMatchingVoice([svRegional, enGeneric], 'sv-SE')).toBe(svRegional);
    expect(pickMatchingVoice([enGeneric], 'sv-SE')).toBeUndefined();
    expect(pickMatchingVoice([], 'en-US')).toBeUndefined();
  });
});

describe('SpeechManager', () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  it('is disabled by default and persists enabled state across subscribers', () => {
    const synth = createFakeSynth();
    const mgr = new SpeechManager({
      isSupported: () => true,
      isMuted: () => false,
      subscribeMute: () => () => {},
      getSynth: () => synth,
      createUtterance: (text) => ({ text, lang: '', rate: 1, pitch: 1 }) as SpeechSynthesisUtterance,
    });

    const listener = vi.fn();
    const unsub = mgr.subscribe(listener);

    expect(mgr.isEnabled()).toBe(false);
    expect(mgr.speak('Hej världen', 'sv')).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();

    expect(mgr.toggleEnabled()).toBe(true);
    expect(mockStorage.get('partyarcade:tts')).toBe('true');
    expect(listener).toHaveBeenCalledWith(true);

    unsub();
    mgr.destroy();
  });

  it('speaks normalized text with locale-matched voice and interrupts prior speech by default', () => {
    const svVoice = createFakeVoice('sv-SE', 'Alva');
    const synth = createFakeSynth([svVoice]);
    let lastUtterance: SpeechSynthesisUtterance | null = null;

    const mgr = new SpeechManager({
      isSupported: () => true,
      isMuted: () => false,
      subscribeMute: () => () => {},
      getSynth: () => synth,
      createUtterance: (text) => {
        lastUtterance = { text, lang: '', rate: 1, pitch: 1 } as SpeechSynthesisUtterance;
        return lastUtterance;
      },
    });

    mgr.setEnabled(true);
    expect(mgr.speak('  Vad   betyder   lagom? ', 'sv', { rate: 1.1 })).toBe(true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(lastUtterance).toMatchObject({
      text: 'Vad betyder lagom?',
      lang: 'sv-SE',
      rate: 1.1,
      voice: svVoice,
    });

    expect(mgr.speak('   ', 'en')).toBe(false);
    expect(mgr.speak('Hello world', 'en', { interrupt: false })).toBe(true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(lastUtterance).toMatchObject({ text: 'Hello world', lang: 'en-US' });

    mgr.destroy();
  });

  it('respects global mute and cancels active speech immediately when muted', () => {
    const synth = createFakeSynth();
    let muted = false;
    let triggerMute: ((m: boolean) => void) | null = null;

    const mgr = new SpeechManager({
      isSupported: () => true,
      isMuted: () => muted,
      subscribeMute: (cb) => {
        triggerMute = cb;
        return () => {
          triggerMute = null;
        };
      },
      getSynth: () => synth,
      createUtterance: (text) => ({ text, lang: '', rate: 1, pitch: 1 }) as SpeechSynthesisUtterance,
    });

    mgr.setEnabled(true);
    expect(mgr.isActive()).toBe(true);
    expect(mgr.speak('Testing', 'en')).toBe(true);

    muted = true;
    triggerMute?.(true);
    expect(mgr.isActive()).toBe(false);
    expect(synth.cancel).toHaveBeenCalledTimes(2);
    expect(mgr.speak('Should stay silent', 'en')).toBe(false);

    mgr.destroy();
  });

  it('degrades gracefully when speechSynthesis is unsupported or throws', () => {
    const unsupported = new SpeechManager({
      isSupported: () => false,
      isMuted: () => false,
      subscribeMute: () => () => {},
      getSynth: () => null,
    });

    unsupported.setEnabled(true);
    expect(unsupported.isActive()).toBe(false);
    expect(unsupported.speak('No speech here', 'sv')).toBe(false);
    unsupported.destroy();

    const brokenSynth = createFakeSynth();
    (brokenSynth.speak as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('Synthesis error');
    });
    const resilient = new SpeechManager({
      isSupported: () => true,
      isMuted: () => false,
      subscribeMute: () => () => {},
      getSynth: () => brokenSynth,
      createUtterance: (text) => ({ text, lang: '', rate: 1, pitch: 1 }) as SpeechSynthesisUtterance,
    });
    resilient.setEnabled(true);
    expect(resilient.speak('Safe failure', 'en')).toBe(false);
    resilient.destroy();
  });
});
