import { Clock, FastForward, Zap } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicDuelState, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

interface ReactionDuelViewProps {
  room: PublicRoomState;
  game: PublicDuelState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onTap: (clientElapsedMs?: number) => void;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function ReactionDuelView({
  room,
  game,
  playerId,
  isTvHost,
  serverTimeOffsetMs,
  onTap,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: ReactionDuelViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt, serverTimeOffsetMs);
  const goShownAtRef = useRef<number | null>(null);
  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const myResult = game.results[playerId];
  const winner = game.roundWinnerId ? room.players.find((p) => p.id === game.roundWinnerId) : null;

  useEffect(() => {
    if (game.stage === 'go') {
      goShownAtRef.current = performance.now();
    } else {
      goShownAtRef.current = null;
    }
  }, [game.round, game.stage]);

  if (game.stage === 'podium') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Leaderboard
          players={room.players}
          isPodium
          isHost={isHost}
          onRematch={onRematch}
          onRandomNext={onRandomNext}
          onReturnToLobby={onReturnToLobby}
        />
      </div>
    );
  }

  const isGo = game.stage === 'go';
  const isReveal = game.stage === 'reveal';

  const handleTap = () => {
    if (isGo) soundManager.pop();
    else soundManager.wrong();
    const elapsed =
      isGo && goShownAtRef.current !== null ? Math.round(performance.now() - goShownAtRef.current) : undefined;
    onTap(elapsed);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-neon">
          {t.party.duel.roundOf} {game.round} / {game.totalRounds}
        </span>
        {(isGo || isReveal) && game.endsAt > 0 && (
          <span className="flex items-center gap-1.5 rounded-full border border-arcade-blue/50 bg-arcade-blue/10 px-3 py-1 font-mono text-xs font-bold text-arcade-blue">
            <Clock className="h-3.5 w-3.5" />
            {timeLeft}
            {t.app.seconds}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <button
            type="button"
            disabled={isTvHost || isSpectator || isReveal || Boolean(myResult)}
            onClick={handleTap}
            aria-live="assertive"
            className={`flex h-64 w-full flex-col items-center justify-center rounded-3xl border-4 p-6 text-center transition-all touch-manipulation select-none sm:h-80 ${
              isReveal
                ? 'border-arcade-blue bg-arcade-surface text-white cursor-default'
                : myResult?.falseStart
                  ? 'border-arcade-coral bg-arcade-coral/25 text-white cursor-default'
                  : isGo
                    ? 'border-white bg-arcade-lime text-slate-950 shadow-glowLime scale-[1.01] cursor-pointer'
                    : 'border-arcade-coral bg-arcade-coral/20 text-white cursor-pointer'
            } disabled:cursor-default`}
          >
            <Zap
              className={`mb-3 h-14 w-14 ${isGo && !myResult?.falseStart ? 'text-slate-950' : 'text-arcade-coral'}`}
            />
            <p className="font-display text-4xl font-bold sm:text-5xl">
              {isReveal
                ? winner
                  ? `${winner.avatar} ${winner.name}`
                  : t.party.duel.noWinner
                : myResult?.falseStart
                  ? t.party.duel.tooEarly
                  : isGo
                    ? t.party.duel.go
                    : t.party.duel.wait}
            </p>
            {isReveal && winner && game.results[winner.id]?.ms !== undefined && (
              <p className="mt-2 font-mono text-2xl font-bold text-arcade-neon">
                {game.results[winner.id].ms} ms
              </p>
            )}
            {!isReveal && myResult && !myResult.falseStart && (
              <p className="mt-2 font-mono text-xl font-bold text-slate-950">{myResult.ms} ms</p>
            )}
          </button>

          {isReveal && (
            <div className="glass-panel p-4 space-y-2" aria-live="polite">
              {Object.entries(game.results)
                .sort(([, a], [, b]) => {
                  if (a.falseStart && !b.falseStart) return 1;
                  if (!a.falseStart && b.falseStart) return -1;
                  return (a.ms ?? 99999) - (b.ms ?? 99999);
                })
                .map(([pid, r]) => {
                  const p = room.players.find((pl) => pl.id === pid);
                  if (!p) return null;
                  return (
                    <div
                      key={pid}
                      className="flex items-center justify-between rounded-xl bg-arcade-card px-4 py-2 text-sm"
                    >
                      <span className="font-semibold text-white">
                        {p.avatar} {p.name}
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          r.falseStart ? 'text-arcade-coral' : 'text-arcade-neon'
                        }`}
                      >
                        {r.falseStart ? t.party.duel.tooEarly : `${r.ms} ms (+${r.points})`}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}

          {isHost && (
            <div className="flex justify-center">
              <button onClick={onSkipRound} className="btn-ghost text-xs">
                <FastForward className="h-3.5 w-3.5 text-arcade-neon" />
                {t.party.skipRound}
              </button>
            </div>
          )}
        </div>

        <Leaderboard players={room.players} />
      </div>
    </div>
  );
}
