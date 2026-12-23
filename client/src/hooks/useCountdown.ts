import { useEffect, useState } from 'react';

export function useCountdown(endsAt: number): number {
  const [remainingMs, setRemainingMs] = useState(() => Math.max(0, endsAt - Date.now()));

  useEffect(() => {
    if (!endsAt || endsAt <= 0) {
      setRemainingMs(0);
      return;
    }
    const tick = () => setRemainingMs(Math.max(0, endsAt - Date.now()));
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [endsAt]);

  return Math.ceil(remainingMs / 1000);
}
