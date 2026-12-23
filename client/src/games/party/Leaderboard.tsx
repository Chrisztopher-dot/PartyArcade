import { Crown, Trophy } from 'lucide-react';
import { ShareButton } from '../../components/ShareButton';
import { useI18n } from '../../i18n/LanguageContext';
import type { Player } from '../../types';
import { buildPodiumShareText } from '../../utils/shareText';

interface LeaderboardProps {
  players: Player[];
  roundPoints?: Record<string, number>;
  isPodium?: boolean;
}

export function Leaderboard({ players, roundPoints, isPodium = false }: LeaderboardProps) {
  const { t } = useI18n();
  const sorted = [...players].filter((p) => !p.isSpectator).sort((a, b) => b.score - a.score);

  if (isPodium) {
    const top3 = sorted.slice(0, 3);
    const medals = ['text-arcade-gold', 'text-slate-300', 'text-amber-600'];
    const heights = ['h-28', 'h-20', 'h-16'];
    return (
      <div className="glass-panel p-6 text-center">
        <div className="mb-5 flex items-center justify-center gap-2">
          <Trophy className="h-6 w-6 text-arcade-gold" />
          <h2 className="font-display text-2xl font-bold text-white">{t.party.trivia.podiumTitle}</h2>
        </div>

        <div className="mb-6 flex items-end justify-center gap-3 sm:gap-5">
          {top3.map((p, idx) => (
            <div key={p.id} className="flex w-24 flex-col items-center sm:w-28">
              {idx === 0 && <Crown className="mb-1 h-6 w-6 text-arcade-gold animate-bounce" />}
              <span className="text-3xl sm:text-4xl">{p.avatar}</span>
              <p className="mt-1 w-full truncate text-sm font-bold text-white">{p.name}</p>
              <p className="font-mono text-xs font-bold text-arcade-blue">{p.score} pts</p>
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

        <div className="mt-5 flex justify-center">
          <ShareButton getText={() => buildPodiumShareText(players, t.party.trivia.podiumTitle)} />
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
