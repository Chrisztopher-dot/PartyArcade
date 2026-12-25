import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createMockAudioContext() {
  const osc = {
    type: 'sine' as OscillatorType,
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    disconnect: vi.fn(),
    onended: null as null | (() => void),
  };
  const filter = {
    type: 'bandpass' as BiquadFilterType,
    frequency: { setValueAtTime: vi.fn() },
    Q: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
  };
  const bufferSrc = {
    buffer: null as AudioBuffer | null,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    disconnect: vi.fn(),
    onended: null as null | (() => void),
  };
  const buffer = {
    getChannelData: vi.fn(() => new Float32Array(256)),
  };
  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => undefined),
    createOscillator: vi.fn(() => ({ ...osc })),
    createGain: vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...filter,
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
    })),
    createBuffer: vi.fn(() => buffer),
    createBufferSource: vi.fn(() => ({ ...bufferSrc })),
  };
  return ctx;
}

describe('soundManager Game Show audio pack', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const mockCtx = createMockAudioContext();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    });
    vi.stubGlobal('window', {
      AudioContext: vi.fn(function () {
        return mockCtx;
      }),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('plays tensionTick, drumrollReveal, and podiumFanfare when unmuted', async () => {
    const { soundManager } = await import('./soundManager');
    soundManager.setMuted(false);

    soundManager.tensionTick(5);
    soundManager.tensionTick(1);
    soundManager.drumrollReveal(400);
    vi.advanceTimersByTime(450);
    soundManager.podiumFanfare();

    const AudioCtxMock = window.AudioContext as unknown as ReturnType<typeof vi.fn>;
    expect(AudioCtxMock).toHaveBeenCalledTimes(1);
    const ctx = AudioCtxMock.mock.results[0].value as ReturnType<typeof createMockAudioContext>;
    expect(ctx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(15);
    expect(ctx.createBufferSource.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('suppresses queued reveal chime when muted before delay completes', async () => {
    const { soundManager } = await import('./soundManager');
    soundManager.setMuted(false);
    soundManager.drumrollReveal(500);

    const AudioCtxMock = window.AudioContext as unknown as ReturnType<typeof vi.fn>;
    const ctx = AudioCtxMock.mock.results[0].value as ReturnType<typeof createMockAudioContext>;
    const oscBeforeMute = ctx.createOscillator.mock.calls.length;

    soundManager.setMuted(true);
    vi.advanceTimersByTime(700);
    expect(ctx.createOscillator.mock.calls.length).toBe(oscBeforeMute);
  });
});
