import { CheckCircle2, Clock, FastForward, Send, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useHostCountdownTick } from '../../hooks/useHostCountdownTick';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { getTranslation, useI18n } from '../../i18n/LanguageContext';
import type { PublicBluffState, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { speechManager } from '../../utils/speechManager';
import { Leaderboard } from './Leaderboard';

interface BluffViewProps {
  room: PublicRoomState;
  game: PublicBluffState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onSubmitBluff: (text: string) => Promise<{ ok: boolean; error?: string }>;
  onVote: (optionId: string) => Promise<{ ok: boolean; error?: string }>;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function BluffView({
  room,
  game,
  playerId,
  isTvHost,
  serverTimeOffsetMs,
  onSubmitBluff,
  onVote,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: BluffViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt, serverTimeOffsetMs);
  const reducedMotion = useReducedMotion();
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastSpokenRef = useRef<string | null>(null);
  const lastRevealCueRef = useRef<string | null>(null);

  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const contestants = room.players.filter((p) => !p.isSpectator);
  const hasSubmitted = Boolean(game.mySubmission) || game.submittedPlayerIds.includes(playerId);
  const hasVoted = Boolean(game.myVoteOptionId) || game.votedPlayerIds.includes(playerId);

  useHostCountdownTick(
    isHost,
    game.stage === 'submit' || game.stage === 'vote',
    timeLeft,
    `bluff:${game.round}:${game.stage}`
  );

  useEffect(() => {
    setFeedback(null);
    if (game.stage === 'submit') setDraft('');
  }, [game.round, game.stage]);

  useEffect(() => {
    if (!isTvHost) return;
    if (game.stage === 'submit' && game.question) {
      const key = `bq:${game.round}:${game.question}`;
      if (lastSpokenRef.current !== key) {
        lastSpokenRef.current = key;
        speechManager.speak(game.question, room.settings.language);
      }
    } else if (game.stage === 'reveal' && game.truth) {
      const key = `br:${game.round}:${game.truth}`;
      if (lastSpokenRef.current !== key) {
        lastSpokenRef.current = key;
        const roomT = getTranslation(room.settings.language);
        speechManager.speak(`${roomT.party.bluff.truthBadge}: ${game.truth}`, room.settings.language);
      }
    }
  }, [isTvHost, game.stage, game.round, game.question, game.truth, room.settings.language]);

  useEffect(() => {
    if (game.stage === 'podium') {
      lastRevealCueRef.current = null;
    }
  }, [game.stage]);

  useEffect(() => {
    if (!isHost || game.stage !== 'reveal') return;
    const key = `bluff-reveal:${game.round}`;
    if (lastRevealCueRef.current !== key) {
      lastRevealCueRef.current = key;
      soundManager.drumrollReveal(520);
    }
  }, [isHost, game.stage, game.round]);

  useEffect(() => {
    return () => {
      if (isTvHost) speechManager.cancel();
      if (isHost) soundManager.cancelShowCues();
    };
  }, [isHost, isTvHost]);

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || busy || hasSubmitted || isTvHost || isSpectator) return;
    setBusy(true);
    setFeedback(null);
    const res = await onSubmitBluff(cleaned);
    setBusy(false);
    if (res?.ok) {
      soundManager.click();
    } else {
      soundManager.wrong();
      const code = res?.error ?? 'GENERIC';
      setFeedback(t.party.errors[code as keyof typeof t.party.errors] ?? t.party.errors.GENERIC);
    }
  };

  const handleVote = async (optionId: string) => {
    if (busy || hasVoted || isTvHost || isSpectator) return;
    setBusy(true);
    setFeedback(null);
    const res = await onVote(optionId);
    setBusy(false);
    if (res?.ok) {
      soundManager.click();
    } else {
      soundManager.wrong();
      const code = res?.error ?? 'GENERIC';
      setFeedback(t.party.errors[code as keyof typeof t.party.errors] ?? t.party.errors.GENERIC);
    }
  };

  const playerName = (id: string) => {
    const p = room.players.find((pl) => pl.id === id);
    return p ? `${p.avatar} ${p.name}` : '';
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-purple">
          🎭 {t.party.bluff.roundOf} {game.round} / {game.totalRounds}
        </span>
        <span
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-sm font-bold ${
            game.stage !== 'reveal' && timeLeft > 0 && timeLeft <= 5
              ? `border-arcade-coral bg-arcade-coral/20 text-arcade-coral ${reducedMotion ? '' : 'tension-pulse'}`
              : 'border-arcade-blue/50 bg-arcade-blue/10 text-arcade-blue'
          }`}
        >
          <Clock className="h-4 w-4" />
          {timeLeft}
          {t.app.seconds}
        </span>
      </div>

      {/* Question prompt card */}
      <div className="glass-panel border-arcade-purple/40 p-6 sm:p-8 text-center" aria-live="polite">
        <Sparkles className="mx-auto mb-2 h-7 w-7 text-arcade-gold" />
        <h2
          className={`font-display font-bold leading-snug text-white ${
            isTvHost ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
          }`}
        >
          {game.question}
        </h2>
        <p className="mt-2 text-xs text-slate-400">
          {game.stage === 'submit'
            ? isTvHost
              ? t.party.bluff.tvHint
              : `${game.submittedPlayerIds.length} / ${contestants.length} ${t.party.bluff.submitted}`
            : game.stage === 'vote'
              ? isTvHost
                ? t.party.bluff.tvVoteHint
                : `${game.votedPlayerIds.length} / ${contestants.length} ${t.party.bluff.voted}`
              : `${t.party.bluff.truthBadge}: ${game.truth ?? ''}`}
        </p>
      </div>

      {/* Stage 1: Submit fake answer */}
      {game.stage === 'submit' && (
        <div className="glass-panel p-5 sm:p-6 space-y-4">
          {!isTvHost && !isSpectator ? (
            hasSubmitted ? (
              <div className="text-center space-y-1.5" aria-live="polite">
                <CheckCircle2 className="mx-auto h-8 w-8 text-arcade-neon" />
                <p className="font-semibold text-arcade-blue">{t.party.bluff.waitingOthers}</p>
                {game.mySubmission && (
                  <p className="text-xs text-slate-400">“{game.mySubmission}”</p>
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                <div className="text-center">
                  <h3 className="font-display text-lg font-bold text-white">{t.party.bluff.submitTitle}</h3>
                  <p className="text-xs text-slate-400">{t.party.bluff.submitSub}</p>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={t.party.bluff.placeholder}
                    maxLength={48}
                    className="flex-1 rounded-xl border-2 border-arcade-border bg-arcade-bg px-4 py-3 text-base text-white placeholder-slate-500 focus:border-arcade-purple focus:outline-none"
                  />
                  <button type="submit" disabled={busy || draft.trim().length < 1} className="btn-lime px-5 py-3">
                    <Send className="h-4 w-4" />
                    {t.party.bluff.submitBtn}
                  </button>
                </div>
                {feedback && (
                  <p role="alert" className="text-center text-sm font-semibold text-arcade-coral">
                    {feedback}
                  </p>
                )}
              </form>
            )
          ) : (
            <div className="flex flex-wrap justify-center gap-2">
              {contestants.map((p) => {
                const done = game.submittedPlayerIds.includes(p.id);
                return (
                  <span
                    key={p.id}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                      done
                        ? 'border-arcade-neon/50 bg-arcade-lime/15 text-arcade-neon'
                        : 'border-arcade-border bg-arcade-card text-slate-400'
                    }`}
                  >
                    {p.avatar} {p.name} {done ? '✓' : '…'}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Stage 2: Vote for the truth */}
      {game.stage === 'vote' && (
        <div className="space-y-3">
          <h3 className="text-center font-display text-lg font-bold text-arcade-gold">
            {t.party.bluff.voteTitle}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {game.options.map((opt) => {
              const selected = game.myVoteOptionId === opt.id;
              const isOwnText =
                opt.isOwn ??
                (Boolean(game.mySubmission) &&
                  opt.text.trim().toLowerCase() === game.mySubmission?.trim().toLowerCase());
              const disabled = isTvHost || isSpectator || hasVoted || busy || isOwnText;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleVote(opt.id)}
                  className={`rounded-2xl border-2 p-4 text-left font-semibold transition-all disabled:cursor-default ${
                    selected
                      ? 'border-arcade-blue bg-arcade-blue/20 text-white'
                      : isOwnText
                        ? 'border-arcade-purple/50 bg-arcade-purple/10 text-slate-300 opacity-75'
                        : 'border-arcade-border bg-arcade-card text-white hover:border-arcade-gold hover:bg-arcade-gold/10'
                  }`}
                >
                  <span className="block text-base">{opt.text}</span>
                  {isOwnText && (
                    <span className="mt-1 inline-block text-[10px] font-bold uppercase tracking-wider text-arcade-purple">
                      {t.party.bluff.ownBluffTag}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {hasVoted && !isTvHost && (
            <p className="text-center text-sm font-semibold text-arcade-blue">{t.party.bluff.waitingVotes}</p>
          )}
          {feedback && (
            <p role="alert" className="text-center text-sm font-semibold text-arcade-coral">
              {feedback}
            </p>
          )}
        </div>
      )}

      {/* Stage 3: Reveal truth, lies & fooled players */}
      {game.stage === 'reveal' && (
        <div className="space-y-4">
          <div
            className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${reducedMotion ? '' : 'animate-popIn'}`}
            aria-live="polite"
          >
            {game.options.map((opt) => {
              const voters = opt.voterIds ?? [];
              const authors = opt.authorIds ?? [];
              return (
                <div
                  key={opt.id}
                  className={`rounded-2xl border-2 p-4 space-y-2 ${
                    opt.isTruth
                      ? 'border-arcade-neon bg-arcade-lime/15 shadow-glowLime'
                      : 'border-arcade-border bg-arcade-card/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-display text-lg font-bold text-white">{opt.text}</span>
                    {opt.isTruth && (
                      <span className="shrink-0 rounded-full bg-arcade-neon px-2 py-0.5 text-[10px] font-bold text-slate-950">
                        {t.party.bluff.truthBadge}
                      </span>
                    )}
                  </div>
                  {!opt.isTruth && authors.length > 0 && (
                    <p className="text-xs text-arcade-purple">
                      {t.party.bluff.writtenBy}: {authors.map(playerName).join(', ')}
                    </p>
                  )}
                  {voters.length > 0 && (
                    <p className="text-xs text-slate-300">
                      {opt.isTruth ? '✅' : `🎭 ${t.party.bluff.fooledLabel}:`}{' '}
                      {voters.map(playerName).join(', ')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <Leaderboard players={room.players} roundPoints={game.roundPoints} />
        </div>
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
