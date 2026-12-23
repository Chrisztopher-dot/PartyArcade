import { Zap } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicDuelState, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

interface ReactionDuelViewProps {
  room: PublicRoomState;
  game: PublicDuelState;
  playerId: string;
  isTvHost: boolean;
  onTap: () => void;
  onReturnToLobby: () => void;
}

export function ReactionDuelView({
  room,
  game,
  playerId,
  isTvHost,
  onTap,
  onReturnToLobby,
}: ReactionDuelViewProps) {
  const { t } = useI18n();
  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const myResult = game.results[playerId];
  const winner = game.roundWinnerId ? room.players.find((p) => p.id === game.roundWinnerId) : null;

  if (game.stage === 'podium') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Leaderboard players={room.players} isPodium />
        {isHost && (
          <div className="flex justify-center">
            <button onClick={onReturnToLobby} className="btn-primary px-8 py-3">
              {t.app.returnToLobby}
            </button>
          </div>
        )}
      </div>
    );
  }

  const isGo = game.stage === 'go';
  const isReveal = game.stage === 'reveal';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-neon">
          {t.party.duel.roundOf} {game.round} / {game.totalRounds}
        </span>
      </div>

      <button
        type="button"
        disabled={isTvHost || isSpectator || isReveal || Boolean(myResult)}
        onClick={() => {
          soundManager.pop();
          onTap();
        }}
        className={`flex h-64 w-full flex-col items-center justify-center rounded-3xl border-4 p-6 text-center transition-all touch-manipulation select-none sm:h-80 ${
          isGo
            ? 'border-white bg-arcade-lime text-slate-950 shadow-glowLime scale-[1.01] cursor-pointer'
            : isReveal
              ? 'border-arcade-blue bg-arcade-surface text-white cursor-default'
              : 'border-arcade-coral bg-arcade-coral/20 text-white cursor-pointer'
        } disabled:cursor-default`}
      >
        <Zap className={`mb-3 h-14 w-14 ${isGo ? 'text-slate-950' : 'text-arcade-coral'}`} />
        <p className="font-display text-4xl font-bold sm:text-5xl">
          {isGo
            ? t.party.duel.go
            : isReveal
              ? winner
                ? `${winner.avatar} ${winner.name}`
                : t.party.duel.noWinner
              : myResult?.falseStart
                ? t.party.duel.tooEarly
                : t.party.duel.wait}
        </p>
        {isReveal && winner && game.results[winner.id]?.ms !== undefined && (
          <p className="mt-2 font-mono text-2xl font-bold text-arcade-neon">
            {game.results[winner.id].ms} ms
          </p>
        )}
        {!isReveal && myResult && !myResult.falseStart && (
          <p className="mt-2 font-mono text-xl font-bold text-slate-950">
            {myResult.ms} ms
          </p>
        )}
      </button>

      {isReveal && (
        <div className="glass-panel p-4 space-y-2">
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
                  <span className={`font-mono font-bold ${r.falseStart ? 'text-arcade-coral' : 'text-arcade-neon'}`}>
                    {r.falseStart ? t.party.duel.tooEarly : `${r.ms} ms (+${r.points})`}
                  </span>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
