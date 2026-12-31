import { Bomb, FastForward, Flame, ShieldAlert, Skull } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicBombState, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

interface OrdbombViewProps {
  room: PublicRoomState;
  game: PublicBombState;
  playerId: string;
  isTvHost: boolean;
  onSubmitWord: (word: string) => Promise<{ ok: boolean; error?: string; points?: number; word?: string }>;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function OrdbombView({
  room,
  game,
  playerId,
  isTvHost,
  onSubmitWord,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: OrdbombViewProps) {
  const { t } = useI18n();
  const reducedMotion = useReducedMotion();
  const [word, setWord] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastPassRef = useRef<number>(game.lastAcceptedAt);
  const lastExplodedRef = useRef<string | null>(null);

  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const contestants = room.players.filter((p) => !p.isSpectator);
  const holder = room.players.find((p) => p.id === game.currentHolderId);
  const eliminated = game.eliminatedPlayerId ? room.players.find((p) => p.id === game.eliminatedPlayerId) : null;
  const roundWinner = game.winnerId ? room.players.find((p) => p.id === game.winnerId) : null;
  const isMyTurn = game.stage === 'playing' && game.currentHolderId === playerId && !isTvHost && !isSpectator;

  // Focus input immediately when bomb lands on this player; clear draft/feedback on turn/round/stage change
  useEffect(() => {
    setFeedback(null);
    if (!isMyTurn) {
      setWord('');
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [isMyTurn, game.combo, game.round, game.stage]);

  // Host-only ticking bomb cue whose cadence accelerates with qualitative fuse heat
  useEffect(() => {
    if (!isHost || game.stage !== 'playing') return;
    const intervalMs = game.fuseHeat === 'hot' ? 280 : game.fuseHeat === 'warm' ? 520 : 880;
    soundManager.bombTick(game.fuseHeat);
    const id = window.setInterval(() => {
      soundManager.bombTick(game.fuseHeat);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isHost, game.stage, game.fuseHeat]);

  // Play crisp pass chime when bomb moves
  useEffect(() => {
    if (game.lastAcceptedAt && game.lastAcceptedAt !== lastPassRef.current) {
      lastPassRef.current = game.lastAcceptedAt;
      if (isHost) soundManager.bombPass();
    }
  }, [game.lastAcceptedAt, isHost]);

  // Reset cue dedupe refs when returning to podium so rematches starting at round 1 replay cues
  useEffect(() => {
    if (game.stage === 'podium') {
      lastExplodedRef.current = null;
    }
  }, [game.stage]);

  // Host-only explosion cue
  useEffect(() => {
    if (!isHost || game.stage !== 'exploded') return;
    const key = `${game.round}:${game.eliminatedPlayerId ?? 'none'}`;
    if (lastExplodedRef.current !== key) {
      lastExplodedRef.current = key;
      soundManager.bombExplosion();
    }
  }, [isHost, game.stage, game.round, game.eliminatedPlayerId]);

  useEffect(() => {
    if (!isHost) return;
    return () => {
      soundManager.cancelShowCues();
    };
  }, [isHost]);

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
    const cleaned = word.trim();
    if (!cleaned || !isMyTurn || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await onSubmitWord(cleaned);
    setSubmitting(false);
    if (res?.ok) {
      setWord('');
      if (!isHost) soundManager.bombPass();
    } else {
      soundManager.wrong();
      const code = res?.error ?? 'GENERIC';
      setFeedback(t.party.errors[code as keyof typeof t.party.errors] ?? t.party.errors.GENERIC);
    }
  };

  const heatRing =
    game.fuseHeat === 'hot'
      ? `border-arcade-coral bg-arcade-coral/20 shadow-glowCoral ${reducedMotion ? '' : 'tension-pulse'}`
      : game.fuseHeat === 'warm'
        ? 'border-arcade-gold bg-arcade-gold/15'
        : 'border-arcade-blue/60 bg-arcade-blue/10';

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-coral">
          💣 {t.party.bomb.roundOf} {game.round} / {game.totalRounds}
        </span>
        <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-neon">
          {game.alivePlayerIds.length} / {contestants.length} {t.party.bomb.alive}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          {game.stage === 'exploded' ? (
            <div
              className={`glass-panel border-2 border-arcade-coral bg-arcade-coral/15 p-8 text-center space-y-3 ${
                reducedMotion ? '' : 'animate-shake'
              }`}
              aria-live="assertive"
            >
              <Flame className="mx-auto h-14 w-14 text-arcade-coral" />
              <h2 className="font-display text-4xl font-bold text-arcade-coral sm:text-5xl">
                {t.party.bomb.boom}
              </h2>
              {eliminated && (
                <p className="text-lg font-bold text-white">
                  {eliminated.avatar} {eliminated.name} — {t.party.bomb.eliminated}!
                </p>
              )}
              {roundWinner && (
                <p className="rounded-full border border-arcade-neon/50 bg-arcade-lime/15 px-4 py-1.5 inline-block font-display text-lg font-bold text-arcade-neon">
                  🏆 {t.party.bomb.roundWinner} {roundWinner.avatar} {roundWinner.name}
                </p>
              )}
            </div>
          ) : (
            <div
              className={`glass-panel border-2 p-6 sm:p-8 text-center space-y-4 transition-colors ${heatRing}`}
              aria-live="polite"
            >
              <div className="flex flex-col items-center gap-2">
                <Bomb
                  className={`h-12 w-12 ${
                    game.fuseHeat === 'hot'
                      ? 'text-arcade-coral'
                      : game.fuseHeat === 'warm'
                        ? 'text-arcade-gold'
                        : 'text-arcade-blue'
                  }`}
                />
                <p className="text-xs font-bold uppercase tracking-widest text-slate-300">
                  {t.party.bomb.comboPrompt}
                </p>
                <div className="rounded-2xl border-2 border-white/20 bg-arcade-bg px-8 py-3 font-mono text-4xl font-bold tracking-[0.2em] text-arcade-gold sm:text-5xl">
                  {game.combo}
                </div>
              </div>

              <div className="space-y-1">
                {isMyTurn ? (
                  <p className="font-display text-xl font-bold text-arcade-coral sm:text-2xl">
                    {t.party.bomb.yourTurn}
                  </p>
                ) : (
                  <p className="font-display text-lg font-bold text-white sm:text-xl">
                    {holder ? `${holder.avatar} ${holder.name}` : ''} {t.party.bomb.holderLabel}
                  </p>
                )}
                {isTvHost && <p className="text-xs text-slate-300">{t.party.bomb.tvHint}</p>}
              </div>

              {game.lastWord && (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-arcade-bg/80 px-3 py-1 text-xs text-arcade-neon">
                  ✓ <strong>{game.lastWord.word.toUpperCase()}</strong> (+{game.lastWord.points})
                </p>
              )}

              {isMyTurn && (
                <form onSubmit={(e) => void handleSubmit(e)} className="mx-auto flex max-w-md flex-col gap-2.5 sm:flex-row">
                  <input
                    ref={inputRef}
                    type="text"
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                    placeholder={t.party.bomb.placeholder}
                    maxLength={28}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="flex-1 rounded-xl border-2 border-arcade-border bg-arcade-bg px-4 py-3 text-base font-semibold text-white placeholder-slate-500 focus:border-arcade-gold focus:outline-none"
                  />
                  <button type="submit" disabled={submitting || word.trim().length < 3} className="btn-coral px-5 py-3">
                    {t.party.bomb.submitBtn}
                  </button>
                </form>
              )}

              {feedback && (
                <p role="alert" className="inline-flex items-center gap-1.5 text-sm font-semibold text-arcade-coral">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  {feedback}
                </p>
              )}
            </div>
          )}

          {/* Player ring / alive status */}
          <div className="flex flex-wrap justify-center gap-2">
            {contestants.map((p) => {
              const alive = game.alivePlayerIds.includes(p.id);
              const holding = game.stage === 'playing' && game.currentHolderId === p.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all ${
                    holding
                      ? 'border-arcade-coral bg-arcade-coral/25 text-white scale-105'
                      : alive
                        ? 'border-arcade-border bg-arcade-card text-slate-100'
                        : 'border-arcade-border/40 bg-arcade-bg/40 text-slate-500 line-through opacity-60'
                  }`}
                >
                  {!alive && <Skull className="h-3.5 w-3.5 text-arcade-coral" />}
                  <span>{p.avatar}</span>
                  <span>{p.name}</span>
                  {holding && <span aria-hidden="true">💣</span>}
                </div>
              );
            })}
          </div>

          {game.usedWords.length > 0 && (
            <div className="glass-panel px-4 py-3">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {t.party.bomb.usedWords}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {game.usedWords.map((w) => (
                  <span
                    key={w}
                    className="rounded-lg bg-arcade-card px-2 py-0.5 font-mono text-xs text-slate-300"
                  >
                    {w}
                  </span>
                ))}
              </div>
            </div>
          )}

          {isHost && (
            <div className="flex justify-center">
              <button onClick={onSkipRound} className="btn-ghost text-xs">
                <FastForward className="h-3.5 w-3.5 text-arcade-coral" />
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
