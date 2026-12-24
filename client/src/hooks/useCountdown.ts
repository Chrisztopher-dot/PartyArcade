import { useEffect, useState } from 'react';

/**
 * Synchronized countdown hook.
 * Uses optional `serverTimeOffsetMs` (serverTime - clientDateNow) so phones
 * with drifted wall clocks stay aligned with the server timer.
 */
export function useCountdown(endsAt: number, serverTimeOffsetMs = 0): number {
  const compute = () => Math.max(0, endsAt - (Date.now() + serverTimeOffsetMs));
  const [remainingMs, setRemainingMs] = useState(compute);

  useEffect(() => {
    if (!endsAt || endsAt <= 0) {
      setRemainingMs(0);
      return;
    }
    const tick = () => setRemainingMs(Math.max(0, endsAt - (Date.now() + serverTimeOffsetMs)));
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [endsAt, serverTimeOffsetMs]);

  return Math.ceil(remainingMs / 1000);
}
