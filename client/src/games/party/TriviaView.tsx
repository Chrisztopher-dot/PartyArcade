import { CheckCircle2, Clock, Database, FastForward, Radio, XCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useHostCountdownTick } from '../../hooks/useHostCountdownTick';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { getTranslation, useI18n } from '../../i18n/LanguageContext';
import type { PublicRoomState, PublicTriviaState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { speechManager } from '../../utils/speechManager';
import { Leaderboard } from './Leaderboard';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const OPTION_SHAPES = ['▲', '◆', '●', '■']; // Colorblind-safe markers
const OPTION_COLORS = [
  'border-sky-400/60 hover:bg-sky-500/20',
  'border-rose-400/60 hover:bg-rose-500/20',
  'border-amber-400/60 hover:bg-amber-500/20',
  'border-lime-400/60 hover:bg-lime-500/20',
];

interface TriviaViewProps {
  room: PublicRoomState;
  game: PublicTriviaState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onAnswer: (index: number) => void;
  onSkipRound: () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function TriviaView({
  room,
  game,
  playerId,
  isTvHost,
  serverTimeOffsetMs,
  onAnswer,
  onSkipRound,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: TriviaViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.roundEndsAt, serverTimeOffsetMs);
  const reducedMotion = useReducedMotion();
  const totalSeconds = Math.max(1, Math.round((game.roundDurationMs ?? 15_000) / 1000));
  const me = room.players.find((p) => p.id === playerId);
  const isHost = room.hostPlayerId === playerId;
  const isSpectator = Boolean(me?.isSpectator);
  const activeCount = room.players.filter((p) => !p.isSpectator).length;
  const lastSpokenKeyRef = useRef<string | null>(null);
  const lastRevealCueRef = useRef<string | null>(null);
  const questionId = game.currentQuestion?.id ?? '';
  const questionText = game.currentQuestion?.question ?? '';
  const correctOptionText =
    game.stage === 'reveal' && game.correctIndex !== null && game.currentQuestion
      ? game.currentQuestion.options[game.correctIndex] ?? ''
      : '';

  useHostCountdownTick(isHost, game.stage === 'question', timeLeft, `trivia:${game.round}`);

  useEffect(() => {
    if (!isHost || game.stage !== 'reveal') return;
    const key = `trivia-reveal:${game.round}:${questionId}`;
    if (lastRevealCueRef.current !== key) {
      lastRevealCueRef.current = key;
      soundManager.drumrollReveal(520);
    }
  }, [isHost, game.stage, game.round, questionId]);

  useEffect(() => {
    if (!isHost) return;
    return () => {
      soundManager.cancelShowCues();
    };
  }, [isHost]);

  useEffect(() => {
    if (!isTvHost) return;
    if (game.stage === 'question' && questionText) {
      const key = `q:${game.round}:${questionId}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        speechManager.speak(questionText, room.settings.language);
      }
    } else if (game.stage === 'reveal' && correctOptionText) {
      const key = `r:${game.round}:${questionId}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        const roomT = getTranslation(room.settings.language);
        speechManager.speak(`${roomT.party.trivia.correctAnswerSpeech} ${correctOptionText}`, room.settings.language);
      }
    }
  }, [isTvHost, game.stage, game.round, questionId, questionText, correctOptionText, room.settings.language]);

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

  const q = game.currentQuestion;
  if (!q) return null;

  const sourceLabel = t.party.dataSource[game.dataSource];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-arcade-card border border-arcade-border px-3 py-1 font-mono text-xs font-bold text-arcade-blue">
            {t.party.trivia.roundOf} {game.round} / {game.totalRounds}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-arcade-card border border-arcade-border px-3 py-1 text-xs font-medium text-slate-300">
            {game.dataSource === 'api' ? (
              <Radio className="h-3 w-3 text-arcade-neon" />
            ) : (
              <Database className="h-3 w-3 text-arcade-blue" />
            )}
            {sourceLabel}
          </span>
        </div>

        <div
          className={`flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-mono text-lg font-bold ${
            game.stage === 'question' && timeLeft > 0 && timeLeft <= 5
              ? `border-arcade-coral bg-arcade-coral/20 text-arcade-coral ${reducedMotion ? '' : 'tension-pulse'}`
              : 'border-arcade-blue/50 bg-arcade-blue/10 text-arcade-blue'
          }`}
        >
          <Clock className="h-4 w-4" />
          {timeLeft}
          {t.app.seconds}
        </div>
      </div>

      {/* Timer bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-arcade-card">
        <div
          className={`h-full transition-all duration-300 ${timeLeft <= 5 ? 'bg-arcade-coral' : 'bg-arcade-blue'}`}
          style={{
            width: `${game.stage === 'question' ? Math.min(100, (timeLeft / totalSeconds) * 100) : 100}%`,
          }}
        />
      </div>

      {/* Question Card */}
      <div className="glass-panel p-6 sm:p-8 text-center" aria-live="polite">
        <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-arcade-gold">
          {t.party.categories[q.category as keyof typeof t.party.categories] ?? q.category}
        </p>
        <h2
          className={`font-display font-bold leading-tight text-white ${
            isTvHost ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
          }`}
        >
          {q.question}
        </h2>
        <p className="mt-3 text-xs text-slate-400">
          {game.answeredPlayerIds.length} / {activeCount} {t.party.trivia.answered}
          {isTvHost && game.stage === 'question' ? ` · ${t.party.trivia.tvHint}` : ''}
        </p>
      </div>

      {/* Options */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {q.options.map((opt, idx) => {
          const isSelected = game.myAnswer?.optionIndex === idx;
          const isCorrect = game.stage === 'reveal' && game.correctIndex === idx;
          const isWrongSelection = game.stage === 'reveal' && isSelected && game.correctIndex !== idx;
          const canClick = game.stage === 'question' && !game.myAnswer && !isSpectator && !isTvHost;

          let stateStyle = OPTION_COLORS[idx];
          if (isCorrect) {
            stateStyle = 'border-arcade-neon bg-arcade-lime/25 text-white shadow-glowLime';
          } else if (isWrongSelection) {
            stateStyle = 'border-arcade-coral bg-arcade-coral/25 text-white';
          } else if (isSelected) {
            stateStyle = 'border-arcade-blue bg-arcade-blue/25 text-white';
          } else if (game.stage === 'reveal') {
            stateStyle = 'border-arcade-border bg-arcade-card/40 opacity-50';
          }

          return (
            <button
              key={idx}
              disabled={!canClick}
              onClick={() => {
                soundManager.click();
                onAnswer(idx);
              }}
              className={`flex items-center gap-3 rounded-2xl border-2 bg-arcade-card/90 p-4 text-left transition-all disabled:cursor-default ${stateStyle}`}
            >
              <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-xl bg-arcade-bg font-display leading-none text-white">
                <span className="text-sm font-bold">{OPTION_LABELS[idx]}</span>
                <span className="text-[8px] text-slate-400" aria-hidden="true">
                  {OPTION_SHAPES[idx]}
                </span>
              </span>
              <span className={`font-semibold ${isTvHost ? 'text-lg' : 'text-sm sm:text-base'}`}>{opt}</span>
              {isCorrect && <CheckCircle2 className="ml-auto h-5 w-5 shrink-0 text-arcade-neon" />}
              {isWrongSelection && <XCircle className="ml-auto h-5 w-5 shrink-0 text-arcade-coral" />}
            </button>
          );
        })}
      </div>

      {/* Feedback banner */}
      {game.stage === 'question' && game.myAnswer && (
        <p className="text-center text-sm font-semibold text-arcade-blue" aria-live="polite">
          {t.party.trivia.waitingOthers}
        </p>
      )}
      {game.stage === 'reveal' && !isTvHost && !isSpectator && (
        <div
          className={`glass-panel p-4 text-center ${reducedMotion ? '' : 'animate-popIn'}`}
          aria-live="polite"
        >
          {game.myAnswer ? (
            game.myAnswer.optionIndex === game.correctIndex ? (
              <p className="font-display text-lg font-bold text-arcade-neon">
                {t.party.trivia.correct} +{game.myAnswer.points} {t.party.trivia.pointsEarned}
              </p>
            ) : (
              <p className="font-display text-lg font-bold text-arcade-coral">{t.party.trivia.wrong}</p>
            )
          ) : (
            <p className="font-display text-lg font-bold text-arcade-gold">{t.party.trivia.timesUp}</p>
          )}
        </div>
      )}

      {game.stage === 'reveal' && <Leaderboard players={room.players} roundPoints={game.roundPoints} />}

      {isHost && (
        <div className="flex justify-center pt-1">
          <button onClick={onSkipRound} className="btn-ghost text-xs">
            <FastForward className="h-3.5 w-3.5 text-arcade-blue" />
            {t.party.skipRound}
          </button>
        </div>
      )}
    </div>
  );
}
