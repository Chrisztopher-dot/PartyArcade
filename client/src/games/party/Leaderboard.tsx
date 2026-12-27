import { Award, Crown, RefreshCw, Shuffle, Trophy } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { ShareButton } from '../../components/ShareButton';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useI18n } from '../../i18n/LanguageContext';
import type { Player } from '../../types';
import { buildPodiumShareText } from '../../utils/shareText';
import { soundManager } from '../../utils/soundManager';

interface LeaderboardProps {
  players: Player[];
  roundPoints?: Record<string, number>;
  isPodium?: boolean;
  isHost?: boolean;
  onRematch?: () => void;
  onRandomNext?: () => void;
  onReturnToLobby?: () => void;
}

export function Leaderboard({
  players,
  roundPoints,
  isPodium = false,
  isHost = false,
  onRematch,
  onRandomNext,
  onReturnToLobby,
}: LeaderboardProps) {
  const { language, t } = useI18n();
  const reducedMotion = useReducedMotion();
  const fanfarePlayedRef = useRef(false);
  const contestants = players.filter((p) => !p.isSpectator);
  const sorted = [...contestants].sort((a, b) => b.score - a.score);

  useEffect(() => {
    if (isPodium && isHost && !fanfarePlayedRef.current) {
      fanfarePlayedRef.current = true;
      soundManager.podiumFanfare();
    }
    if (!isPodium) {
      fanfarePlayedRef.current = false;
    }
  }, [isPodium, isHost]);

  useEffect(() => {
    if (!isPodium || !isHost) return;
    return () => {
      soundManager.cancelShowCues();
    };
  }, [isPodium, isHost]);

  if (isPodium) {
    const top3 = sorted.slice(0, 3);
    const medals = ['text-arcade-gold', 'text-slate-300', 'text-amber-600'];
    const heights = ['h-28', 'h-20', 'h-16'];

    const awards: Array<{ icon: string; label: string; player: Player; value: number }> = [];
    const pickTop = (getter: (p: Player) => number, icon: string, label: string) => {
      const winner = [...contestants].sort((a, b) => getter(b) - getter(a))[0];
      if (winner && getter(winner) > 0) {
        awards.push({ icon, label, player: winner, value: getter(winner) });
      }
    };
    pickTop((p) => p.stats.fastAnswers, '⚡', t.party.awardFastest);
    pickTop((p) => p.stats.imposterWins, '🕵️', t.party.awardDetective);
    pickTop((p) => p.stats.drawWins, '🎨', t.party.awardArtist);
    pickTop((p) => p.stats.correctGuesses, '🎯', t.party.awardGuesser);
    pickTop((p) => p.stats.bombWins ?? 0, '💣', t.party.awardBombSurvivor);
    pickTop((p) => p.stats.bluffFools ?? 0, '🎭', t.party.awardBluffMaster);

    return (
      <div className="glass-panel p-6 text-center space-y-5" aria-live="polite">
        <div className="flex items-center justify-center gap-2">
          <Trophy className="h-6 w-6 text-arcade-gold" />
          <h2 className="font-display text-2xl font-bold text-white">{t.party.trivia.podiumTitle}</h2>
        </div>

        <div className="flex items-end justify-center gap-2 sm:gap-5">
          {top3.map((p, idx) => (
            <div key={p.id} className="flex min-w-0 flex-1 max-w-28 flex-col items-center">
              {idx === 0 && (
                <Crown className={`mb-1 h-6 w-6 text-arcade-gold ${reducedMotion ? '' : 'animate-bounce'}`} />
              )}
              <span className="text-3xl sm:text-4xl">{p.avatar}</span>
              <p className="mt-1 w-full truncate text-sm font-bold text-white">{p.name}</p>
              <p className="font-mono text-xs font-bold text-arcade-blue">{p.score} {t.app.points}</p>
              <div
                className={`mt-2 flex w-full items-start justify-center rounded-t-xl border border-arcade-border bg-arcade-card pt-2 font-display text-xl font-bold ${heights[idx]} ${medals[idx]}`}
              >
                #{idx + 1}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2 text-left">
          {sorted.map((p, idx) => (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-xl border border-arcade-border bg-arcade-card/70 px-4 py-2.5"
            >
              <div className="flex items-center gap-3">
                <span className="w-6 font-mono text-sm font-bold text-slate-400">#{idx + 1}</span>
                <span className="text-xl">{p.avatar}</span>
                <span className="font-semibold text-white">{p.name}</span>
              </div>
              <span className="font-mono font-bold text-arcade-neon">{p.score}</span>
            </div>
          ))}
        </div>

        {awards.length > 0 && (
          <div className="rounded-2xl border border-arcade-gold/30 bg-arcade-gold/5 p-4 text-left">
            <p className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-arcade-gold">
              <Award className="h-4 w-4" />
              {t.party.mvpAwards}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {awards.map((a) => (
                <div
                  key={a.label}
                  className="flex items-center justify-between rounded-xl bg-arcade-card/80 px-3 py-2 text-xs"
                >
                  <span className="text-slate-300">
                    {a.icon} {a.label}
                  </span>
                  <span className="font-bold text-white">
                    {a.player.avatar} {a.player.name} ({a.value})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <ShareButton getText={() => buildPodiumShareText(players, t.party.trivia.podiumTitle, language)} />
          {isHost && onRematch && (
            <button type="button" onClick={onRematch} className="btn-lime px-5 py-2.5 text-sm">
              <RefreshCw className="h-4 w-4" />
              {t.party.rematchBtn}
            </button>
          )}
          {isHost && onRandomNext && (
            <button type="button" onClick={onRandomNext} className="btn-coral px-5 py-2.5 text-sm">
              <Shuffle className="h-4 w-4" />
              {t.party.randomNextBtn}
            </button>
          )}
          {isHost && onReturnToLobby && (
            <button type="button" onClick={onReturnToLobby} className="btn-primary px-6 py-2.5 text-sm">
              {t.app.returnToLobby}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="glass-panel p-4">
      <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-slate-300">
        <Trophy className="h-4 w-4 text-arcade-gold" />
        {t.party.leaderboard}
      </h3>
      <div className="space-y-1.5">
        {sorted.map((p, idx) => {
          const delta = roundPoints?.[p.id];
          return (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-xl bg-arcade-card/70 px-3 py-2 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="w-5 font-mono text-xs text-slate-400">{idx + 1}.</span>
                <span>{p.avatar}</span>
                <span className="truncate font-semibold text-white">{p.name}</span>
              </div>
              <div className="flex items-center gap-2 font-mono">
                {delta !== undefined && delta > 0 && (
                  <span className="text-xs font-bold text-arcade-neon">+{delta}</span>
                )}
                <span className="font-bold text-arcade-blue">{p.score}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
