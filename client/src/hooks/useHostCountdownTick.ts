import { useEffect, useRef } from 'react';
import { soundManager } from '../utils/soundManager';

/**
 * Plays a single host-only Web Audio tension tick for each of the final 5 seconds
 * of a timed PartyBox round. Never plays on guest devices.
 */
export function useHostCountdownTick(isHost: boolean, active: boolean, timeLeft: number, roundKey: string): void {
  const lastTickRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isHost || !active) {
      lastTickRef.current = null;
      return;
    }
    if (timeLeft >= 1 && timeLeft <= 5) {
      const key = `${roundKey}:${timeLeft}`;
      if (lastTickRef.current !== key) {
        lastTickRef.current = key;
        soundManager.tensionTick(timeLeft);
      }
    }
  }, [isHost, active, timeLeft, roundKey]);
}
