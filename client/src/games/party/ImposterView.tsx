import { Clock, EyeOff, ShieldAlert, Vote } from 'lucide-react';
import { useEffect } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicImposterState, PublicRoomState } from '../../types';
import { unlockAchievement } from '../../utils/achievements';
import { soundManager } from '../../utils/soundManager';

interface ImposterViewProps {
  room: PublicRoomState;
  game: PublicImposterState;
  playerId: string;
  isTvHost: boolean;
  onReadyToVote: () => void;
  onVote: (targetId: string) => void;
  onReturnToLobby: () => void;
}

export function ImposterView({
  room,
  game,
  playerId,
  isTvHost,
  onReadyToVote,
  onVote,
  onReturnToLobby,
}: ImposterViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt);
  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const contestants = room.players.filter((p) => !p.isSpectator);
  const hasVoted = game.votedPlayerIds.includes(playerId);

  useEffect(() => {
    if (game.stage === 'results' && !isSpectator && !isTvHost) {
      const won =
        (game.imposterId === playerId && game.imposterWon) ||
        (game.imposterId !== playerId && !game.imposterWon);
      if (won) {
        unlockAchievement('master_detective');
        soundManager.fanfare();
      }
    }
  }, [game.imposterId, game.imposterWon, game.stage, isSpectator, isTvHost, playerId]);

  const imposterPlayer = game.imposterId ? room.players.find((p) => p.id === game.imposterId) : null;
  const eliminatedPlayer = game.eliminatedId ? room.players.find((p) => p.id === game.eliminatedId) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 text-xs font-semibold text-slate-300">
          {t.party.imposter.categoryLabel}: <strong className="text-arcade-blue">{game.category}</strong>
        </span>
        {game.stage !== 'results' && (
          <span className="flex items-center gap-1.5 rounded-full border border-arcade-coral/50 bg-arcade-coral/10 px-3 py-1 font-mono text-sm font-bold text-arcade-coral">
            <Clock className="h-4 w-4" />
            {timeLeft}
            {t.app.seconds}
          </span>
        )}
      </div>

      {/* Role Card */}
      {game.stage !== 'results' && (
        <div
          className={`glass-panel p-6 text-center ${
            !isTvHost && game.isImposter ? 'border-arcade-coral/70 shadow-glowCoral' : 'border-arcade-blue/50'
          }`}
        >
          {isTvHost || isSpectator ? (
            <div className="flex flex-col items-center gap-2">
              <EyeOff className="h-8 w-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-300">{t.party.imposter.tvHidden}</p>
            </div>
          ) : game.isImposter ? (
            <>
              <ShieldAlert className="mx-auto mb-2 h-10 w-10 text-arcade-coral" />
              <h2 className="font-display text-2xl font-bold text-arcade-coral">
                {t.party.imposter.youAreImposter}
              </h2>
              <p className="mt-2 text-sm text-slate-300">{t.party.imposter.imposterHint}</p>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                {t.party.imposter.crewHint}
              </p>
              <h2 className="mt-1 font-display text-4xl font-bold text-arcade-neon">{game.secretWord}</h2>
            </>
          )}
        </div>
      )}

      {/* Stage: Discuss */}
      {game.stage === 'discuss' && (
        <div className="glass-panel p-6 text-center space-y-4">
          <h3 className="font-display text-2xl font-bold text-white">{t.party.imposter.discussTitle}</h3>
          <p className="text-sm text-slate-300">{t.party.imposter.discussSub}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {contestants.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-2 rounded-full border border-arcade-border bg-arcade-card px-3 py-1.5 text-sm"
              >
                <span>{p.avatar}</span>
                <span className="font-semibold text-white">{p.name}</span>
              </div>
            ))}
          </div>
          {!isSpectator && !isTvHost && (
            <button
              onClick={() => {
                soundManager.click();
                onReadyToVote();
              }}
              disabled={game.readyToVote.includes(playerId)}
              className="btn-coral"
            >
              <Vote className="h-4 w-4" />
              {t.party.imposter.readyToVote} ({game.readyToVote.length})
            </button>
          )}
          {isHost && (
            <div>
              <button
                onClick={() => {
                  soundManager.click();
                  onReadyToVote();
                }}
                className="btn-primary text-sm"
              >
                {t.party.imposter.forceVote}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Stage: Vote */}
      {game.stage === 'vote' && (
        <div className="glass-panel p-6 space-y-4">
          <h3 className="text-center font-display text-2xl font-bold text-white">
            {t.party.imposter.voteTitle}
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {contestants.map((p) => (
              <button
                key={p.id}
                disabled={isSpectator || isTvHost || hasVoted}
                onClick={() => {
                  soundManager.click();
                  onVote(p.id);
                }}
                className="relative flex flex-col items-center gap-1.5 rounded-2xl border-2 border-arcade-border bg-arcade-card p-4 transition-all hover:border-arcade-coral hover:bg-arcade-coral/15 disabled:opacity-60 disabled:cursor-default"
              >
                {game.votedPlayerIds.includes(p.id) && (
                  <span className="absolute right-2 top-2 rounded-full bg-arcade-neon/20 px-1.5 py-0.5 text-[10px] font-bold text-arcade-neon">
                    ✓
                  </span>
                )}
                <span className="text-3xl">{p.avatar}</span>
                <span className="font-bold text-white">{p.name}</span>
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-slate-400">
            {game.votedPlayerIds.length} / {contestants.length} {t.party.imposter.voted}
          </p>
        </div>
      )}

      {/* Stage: Results */}
      {game.stage === 'results' && (
        <div className="glass-panel p-6 text-center space-y-4 animate-popIn">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
            {t.party.imposter.resultsTitle}
          </p>
          <h2
            className={`font-display text-3xl font-bold ${
              game.imposterWon ? 'text-arcade-coral' : 'text-arcade-neon'
            }`}
          >
            {game.imposterWon ? t.party.imposter.imposterWins : t.party.imposter.crewWins}
          </h2>
          {!eliminatedPlayer && (
            <p className="text-sm text-arcade-gold">{t.party.imposter.tieNoElim}</p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-arcade-coral/40 bg-arcade-coral/10 p-4">
              <p className="text-xs text-slate-300">{t.party.imposter.imposterWas}</p>
              <p className="mt-1 font-display text-xl font-bold text-white">
                {imposterPlayer?.avatar} {imposterPlayer?.name}
              </p>
            </div>
            <div className="rounded-xl border border-arcade-neon/40 bg-arcade-neon/10 p-4">
              <p className="text-xs text-slate-300">{t.party.imposter.secretWordWas}</p>
              <p className="mt-1 font-display text-xl font-bold text-arcade-neon">{game.secretWord}</p>
            </div>
          </div>

          <div className="space-y-1.5 text-left">
            {contestants.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl bg-arcade-card px-4 py-2 text-sm"
              >
                <span>
                  {p.avatar} <strong className="text-white">{p.name}</strong>
                </span>
                <span className="font-mono text-arcade-blue">
                  {game.voteCounts[p.id] ?? 0} votes · {p.score} pts
                </span>
              </div>
            ))}
          </div>

          {isHost && (
            <button onClick={onReturnToLobby} className="btn-primary mt-2 px-8 py-3">
              {t.app.returnToLobby}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
