import { Clock, FastForward, Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useHostCountdownTick } from '../../hooks/useHostCountdownTick';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { getTranslation, useI18n } from '../../i18n/LanguageContext';
import type { PublicLikelyState, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { speechManager } from '../../utils/speechManager';
import { Leaderboard } from './Leaderboard';

interface MostLikelyViewProps {
  room: PublicRoomState;
  game: PublicLikelyState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onVote: (targetId: string) => void;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function MostLikelyView({
  room,
  game,
  playerId,
  isTvHost,
  serverTimeOffsetMs,
  onVote,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: MostLikelyViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt, serverTimeOffsetMs);
  const reducedMotion = useReducedMotion();
  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const contestants = room.players.filter((p) => !p.isSpectator);
  const hasVoted = game.votedPlayerIds.includes(playerId);
  const lastSpokenKeyRef = useRef<string | null>(null);
  const lastRevealCueRef = useRef<string | null>(null);
  const winnerNames = contestants
    .filter((p) => game.winnerIds.includes(p.id))
    .map((w) => w.name)
    .join(', ');

  useHostCountdownTick(isHost, game.stage === 'vote', timeLeft, `likely:${game.round}`);

  useEffect(() => {
    if (!isHost || game.stage !== 'reveal') return;
    const key = `likely-reveal:${game.round}`;
    if (lastRevealCueRef.current !== key) {
      lastRevealCueRef.current = key;
      soundManager.drumrollReveal(520);
    }
  }, [isHost, game.stage, game.round]);

  useEffect(() => {
    if (!isHost) return;
    return () => {
      soundManager.cancelShowCues();
    };
  }, [isHost]);

  useEffect(() => {
    if (!isTvHost) return;
    if (game.stage === 'vote' && game.prompt) {
      const key = `p:${game.round}:${game.prompt}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        speechManager.speak(game.prompt, room.settings.language);
      }
    } else if (game.stage === 'reveal' && winnerNames) {
      const key = `r:${game.round}:${winnerNames}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        const roomT = getTranslation(room.settings.language);
        speechManager.speak(`${roomT.party.likely.winnerBanner} ${winnerNames}`, room.settings.language);
      }
    }
  }, [isTvHost, game.stage, game.round, game.prompt, winnerNames, room.settings.language]);

  useEffect(() => {
    if (!isTvHost) return;
    return () => {
      speechManager.cancel();
    };
  }, [isTvHost]);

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

  const totalVotes = Math.max(
    1,
    Object.values(game.voteCounts).reduce((a, b) => a + b, 0)
  );
  const winners = contestants.filter((p) => game.winnerIds.includes(p.id));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-purple">
          {t.party.likely.roundOf} {game.round} / {game.totalRounds}
        </span>
        <span
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-sm font-bold ${
            game.stage === 'vote' && timeLeft > 0 && timeLeft <= 5
              ? `border-arcade-coral bg-arcade-coral/20 text-arcade-coral ${reducedMotion ? '' : 'tension-pulse'}`
              : 'border-arcade-blue/50 bg-arcade-blue/10 text-arcade-blue'
          }`}
        >
          <Clock className="h-4 w-4" />
          {timeLeft}
          {t.app.seconds}
        </span>
      </div>

      <div className="glass-panel p-6 sm:p-8 text-center border-arcade-purple/40" aria-live="polite">
        <Sparkles className="mx-auto mb-2 h-7 w-7 text-arcade-gold" />
        <h2
          className={`font-display font-bold leading-snug text-white ${
            isTvHost ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
          }`}
        >
          {game.prompt}
        </h2>
        <p className="mt-2 text-xs text-slate-400">
          {isTvHost && game.stage === 'vote'
            ? t.party.likely.tvHint
            : `${game.votedPlayerIds.length} / ${contestants.length} ${t.party.likely.voted}`}
        </p>
      </div>

      {game.stage === 'vote' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {contestants.map((p) => (
            <button
              key={p.id}
              disabled={isTvHost || isSpectator || hasVoted}
              onClick={() => {
                soundManager.click();
                onVote(p.id);
              }}
              className="relative flex flex-col items-center gap-2 rounded-2xl border-2 border-arcade-border bg-arcade-card p-4 transition-all hover:border-arcade-purple hover:bg-arcade-purple/15 active:scale-95 disabled:opacity-60 disabled:cursor-default"
            >
              {game.votedPlayerIds.includes(p.id) && (
                <span className="absolute right-2 top-2 rounded-full bg-arcade-blue/20 px-1.5 py-0.5 text-[10px] font-bold text-arcade-blue">
                  {t.party.likely.voted}
                </span>
              )}
              <span className="text-4xl">{p.avatar}</span>
              <span className="font-bold text-white">{p.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div
          className={`glass-panel p-5 space-y-4 ${reducedMotion ? '' : 'animate-popIn'}`}
          aria-live="polite"
        >
          {winners.length > 0 && (
            <p className="text-center font-display text-xl font-bold text-arcade-neon">
              {t.party.likely.winnerBanner} {winners.map((w) => `${w.avatar} ${w.name}`).join(', ')}
            </p>
          )}
          <div className="space-y-2.5">
            {contestants
              .map((p) => ({ p, count: game.voteCounts[p.id] ?? 0 }))
              .sort((a, b) => b.count - a.count)
              .map(({ p, count }) => {
                const isWinner = game.winnerIds.includes(p.id);
                const pct = Math.round((count / totalVotes) * 100);
                return (
                  <div key={p.id} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-white">
                        {p.avatar} {p.name} {isWinner ? '👑' : ''}
                      </span>
                      <span className="font-mono text-xs text-slate-300">
                        {count} {count === 1 ? t.party.likely.vote : t.party.likely.votes}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-arcade-bg">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isWinner ? 'bg-arcade-neon' : 'bg-arcade-blue/70'
                        }`}
                        style={{ width: `${count > 0 ? pct : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {game.stage === 'vote' && hasVoted && (
        <p className="text-center text-sm font-semibold text-arcade-blue">{t.party.likely.waitingOthers}</p>
      )}

      {isHost && (
        <div className="flex justify-center pt-1">
          <button onClick={onSkipRound} className="btn-ghost text-xs">
            <FastForward className="h-3.5 w-3.5 text-arcade-purple" />
            {t.party.skipRound}
          </button>
        </div>
      )}
    </div>
  );
}
