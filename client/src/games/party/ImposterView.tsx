import { Clock, EyeOff, FastForward, Mic, RefreshCw, ShieldAlert, Shuffle, Vote } from 'lucide-react';
import { useEffect } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useHostCountdownTick } from '../../hooks/useHostCountdownTick';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicImposterState, PublicRoomState } from '../../types';
import { unlockAchievement } from '../../utils/achievements';
import { soundManager } from '../../utils/soundManager';

interface ImposterViewProps {
  room: PublicRoomState;
  game: PublicImposterState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onReadyToVote: (force?: boolean) => void;
  onVote: (targetId: string) => void;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function ImposterView({
  room,
  game,
  playerId,
  isTvHost,
  serverTimeOffsetMs,
  onReadyToVote,
  onVote,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: ImposterViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt, serverTimeOffsetMs);
  const reducedMotion = useReducedMotion();
  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const contestants = room.players.filter((p) => !p.isSpectator);
  const hasVoted = game.votedPlayerIds.includes(playerId);

  useHostCountdownTick(
    isHost,
    game.stage === 'discuss' || game.stage === 'vote',
    timeLeft,
    `imposter:${game.stage}`
  );

  useEffect(() => {
    if (game.stage === 'results' && !isSpectator && !isTvHost) {
      const iAmImposter = game.imposterIds?.includes(playerId) || game.imposterId === playerId;
      const won = (iAmImposter && game.imposterWon) || (!iAmImposter && !game.imposterWon);
      if (won) {
        unlockAchievement('master_detective');
        soundManager.fanfare();
      }
    }
  }, [game.imposterId, game.imposterIds, game.imposterWon, game.stage, isSpectator, isTvHost, playerId]);

  useEffect(() => {
    if (!isHost) return;
    return () => {
      soundManager.cancelShowCues();
    };
  }, [isHost]);

  const revealedImposterIds = game.imposterIds?.length ? game.imposterIds : game.imposterId ? [game.imposterId] : [];
  const imposterPlayers = contestants.filter((p) => revealedImposterIds.includes(p.id));
  const eliminatedPlayer = game.eliminatedId ? room.players.find((p) => p.id === game.eliminatedId) : null;
  const firstSpeaker = game.firstSpeakerId ? room.players.find((p) => p.id === game.firstSpeakerId) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 text-xs font-semibold text-slate-300">
          {t.party.imposter.categoryLabel}: <strong className="text-arcade-blue">{game.category}</strong>
        </span>
        {game.stage !== 'results' && (
          <span
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-sm font-bold ${
              timeLeft > 0 && timeLeft <= 5
                ? `border-arcade-coral bg-arcade-coral/25 text-arcade-coral ${reducedMotion ? '' : 'tension-pulse'}`
                : 'border-arcade-coral/50 bg-arcade-coral/10 text-arcade-coral'
            }`}
          >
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
          aria-live="polite"
        >
          {game.stage === 'reveal' && (
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-arcade-gold">
              {t.party.imposter.roleReveal}
            </p>
          )}
          {isTvHost || isSpectator ? (
            <div className="flex flex-col items-center gap-2">
              <EyeOff className="h-8 w-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-300">
                {isTvHost ? t.party.imposter.tvHidden : t.party.imposter.spectatorHidden}
              </p>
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
          {firstSpeaker && (
            <p className="inline-flex items-center gap-1.5 rounded-full border border-arcade-gold/40 bg-arcade-gold/10 px-3.5 py-1 text-xs font-bold text-arcade-gold">
              <Mic className="h-3.5 w-3.5" />
              {t.party.firstSpeaker} {firstSpeaker.avatar} {firstSpeaker.name}
            </p>
          )}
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
                onReadyToVote(false);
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
                  onReadyToVote(true);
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
                  <span className="absolute right-2 top-2 rounded-full bg-arcade-blue/20 px-1.5 py-0.5 text-[10px] font-bold text-arcade-blue">
                    {t.party.imposter.votedProgress}
                  </span>
                )}
                <span className="text-3xl">{p.avatar}</span>
                <span className="font-bold text-white">{p.name}</span>
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-slate-400" aria-live="polite">
            {game.votedPlayerIds.length} / {contestants.length} {t.party.imposter.votedProgress}
          </p>
        </div>
      )}

      {/* Stage: Results */}
      {game.stage === 'results' && (
        <div className="glass-panel p-6 text-center space-y-4 animate-popIn" aria-live="polite">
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
          {game.imposterForfeit ? (
            <p className="text-sm text-arcade-gold">{t.party.imposter.imposterForfeitWin}</p>
          ) : !eliminatedPlayer ? (
            <p className="text-sm text-arcade-gold">{t.party.imposter.tieNoElim}</p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-arcade-coral/40 bg-arcade-coral/10 p-4">
              <p className="text-xs text-slate-300">
                {imposterPlayers.length > 1
                  ? t.party.imposter.impostersWere
                  : t.party.imposter.imposterWas}
              </p>
              <p className="mt-1 font-display text-xl font-bold text-white">
                {imposterPlayers.map((ip) => `${ip.avatar} ${ip.name}`).join(', ')}
              </p>
            </div>
            <div className="rounded-xl border border-arcade-neon/40 bg-arcade-neon/10 p-4">
              <p className="text-xs text-slate-300">{t.party.imposter.secretWordWas}</p>
              <p className="mt-1 font-display text-xl font-bold text-arcade-neon">{game.secretWord}</p>
            </div>
          </div>

          <div className="space-y-1.5 text-left">
            {contestants.map((p) => {
              const count = game.voteCounts[p.id] ?? 0;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl bg-arcade-card px-4 py-2 text-sm"
                >
                  <span>
                    {p.avatar} <strong className="text-white">{p.name}</strong>
                  </span>
                  <span className="font-mono text-arcade-blue">
                    {count} {count === 1 ? t.party.likely.vote : t.party.likely.votes} · {p.score}{' '}
                    {t.app.points}
                  </span>
                </div>
              );
            })}
          </div>

          {isHost && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button onClick={onRematch} className="btn-lime px-5 py-2.5 text-sm">
                <RefreshCw className="h-4 w-4" />
                {t.party.rematchBtn}
              </button>
              <button onClick={onRandomNext} className="btn-coral px-5 py-2.5 text-sm">
                <Shuffle className="h-4 w-4" />
                {t.party.randomNextBtn}
              </button>
              <button onClick={onReturnToLobby} className="btn-primary px-6 py-2.5 text-sm">
                {t.app.returnToLobby}
              </button>
            </div>
          )}
        </div>
      )}

      {isHost && game.stage !== 'results' && (
        <div className="flex justify-center pt-1">
          <button onClick={onSkipRound} className="btn-ghost text-xs">
            <FastForward className="h-3.5 w-3.5 text-arcade-coral" />
            {t.party.skipRound}
          </button>
        </div>
      )}
    </div>
  );
}
