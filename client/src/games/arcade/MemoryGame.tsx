import { Calendar, Flame, RotateCcw, Trophy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShareButton } from '../../components/ShareButton';
import { useI18n } from '../../i18n/LanguageContext';
import { unlockAchievement } from '../../utils/achievements';
import { createMemoryDeck, MEMORY_SYMBOLS, type MemoryCard } from '../../utils/arcadeLogic';
import { getTodayKey, hashSeed } from '../../utils/dailySeed';
import { buildMemoryShareText } from '../../utils/shareText';
import { soundManager } from '../../utils/soundManager';
import { getStreak, readJson, recordDailyCompletion, writeJson } from '../../utils/storage';

const BEST_MOVES_KEY = 'partyarcade:memory:bestMoves';
const DAILY_STREAK_KEY = 'partyarcade:memory:dailyStreak';

export function MemoryGame() {
  const { language, t } = useI18n();
  const [dailyMode, setDailyMode] = useState(false);
  const [deck, setDeck] = useState<MemoryCard[]>(() => createMemoryDeck());
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [started, setStarted] = useState(false);
  const [bestMoves, setBestMoves] = useState<number | null>(() => readJson(BEST_MOVES_KEY, null));
  const [streak, setStreak] = useState(() => getStreak(DAILY_STREAK_KEY));
  const [locked, setLocked] = useState(false);
  const mismatchTimerRef = useRef<number | null>(null);
  const flippedRef = useRef<number[]>(flipped);
  const matchedRef = useRef<number[]>(matched);
  const movesRef = useRef<number>(moves);
  const lockedRef = useRef<boolean>(locked);
  const bestMovesRef = useRef<number | null>(bestMoves);
  const deckRef = useRef<MemoryCard[]>(deck);
  flippedRef.current = flipped;
  matchedRef.current = matched;
  movesRef.current = moves;
  lockedRef.current = locked;
  bestMovesRef.current = bestMoves;
  deckRef.current = deck;

  const clearMismatchTimer = useCallback(() => {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearMismatchTimer();
  }, [clearMismatchTimer]);

  const won = matched.length === MEMORY_SYMBOLS.length * 2;

  useEffect(() => {
    if (!started || won) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [started, won]);

  const startNewGame = useCallback((isDaily: boolean) => {
    clearMismatchTimer();
    setDailyMode(isDaily);
    const seed = isDaily ? hashSeed(`memory:${getTodayKey()}`) : undefined;
    const nextDeck = createMemoryDeck(seed);
    deckRef.current = nextDeck;
    flippedRef.current = [];
    matchedRef.current = [];
    movesRef.current = 0;
    lockedRef.current = false;
    setDeck(nextDeck);
    setFlipped([]);
    setMatched([]);
    setMoves(0);
    setElapsedSec(0);
    setStarted(false);
    setLocked(false);
    soundManager.click();
  }, [clearMismatchTimer]);

  const handleFlip = (index: number) => {
    const curDeck = deckRef.current;
    const curFlipped = flippedRef.current;
    const curMatched = matchedRef.current;
    if (
      lockedRef.current ||
      curMatched.length === curDeck.length ||
      curFlipped.includes(index) ||
      curMatched.includes(index)
    ) {
      return;
    }
    if (!started) setStarted(true);
    soundManager.click();

    const nextFlipped = [...curFlipped, index];
    flippedRef.current = nextFlipped;
    setFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      const nextMoves = movesRef.current + 1;
      movesRef.current = nextMoves;
      setMoves(nextMoves);
      const [a, b] = nextFlipped;

      if (curDeck[a].symbol === curDeck[b].symbol) {
        const nextMatched = [...curMatched, a, b];
        matchedRef.current = nextMatched;
        flippedRef.current = [];
        setMatched(nextMatched);
        setFlipped([]);
        soundManager.correct();

        if (nextMatched.length === curDeck.length) {
          soundManager.fanfare();
          if (bestMovesRef.current === null || nextMoves < bestMovesRef.current) {
            bestMovesRef.current = nextMoves;
            setBestMoves(nextMoves);
            writeJson(BEST_MOVES_KEY, nextMoves);
          }
          if (dailyMode) {
            setStreak(recordDailyCompletion(DAILY_STREAK_KEY));
            unlockAchievement('daily_streaker');
          }
        }
      } else {
        lockedRef.current = true;
        setLocked(true);
        clearMismatchTimer();
        mismatchTimerRef.current = window.setTimeout(() => {
          mismatchTimerRef.current = null;
          flippedRef.current = [];
          lockedRef.current = false;
          setFlipped([]);
          setLocked(false);
        }, 650);
      }
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.memory.title}</h1>
          <p className="text-sm text-slate-400">
            {dailyMode ? t.arcade.memory.dailyInfo : t.arcade.memory.hint}
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-xl border border-arcade-border bg-arcade-card p-1">
          <button
            onClick={() => startNewGame(false)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              !dailyMode ? 'bg-arcade-blue text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            {t.arcade.freePlay}
          </button>
          <button
            onClick={() => startNewGame(true)}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              dailyMode ? 'bg-arcade-neon text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            {t.arcade.dailyMode}
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-3 gap-2">
        <div className="glass-panel py-2 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.arcade.memory.moves}</p>
          <p className="font-mono text-xl font-bold text-arcade-blue">{moves}</p>
        </div>
        <div className="glass-panel py-2 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase text-slate-400">
            <Trophy className="h-3 w-3 text-arcade-gold" />
            {t.app.best}
          </p>
          <p className="font-mono text-xl font-bold text-arcade-gold">{bestMoves ?? '—'}</p>
        </div>
        <div className="glass-panel py-2 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase text-slate-400">
            <Flame className="h-3 w-3 text-arcade-coral" />
            {t.app.streak}
          </p>
          <p className="font-mono text-xl font-bold text-arcade-coral">{streak.current}</p>
        </div>
      </div>

      <div className="relative glass-panel p-3" role="grid" aria-label={t.arcade.memory.gridAria}>
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((rowIdx) => (
            <div key={rowIdx} role="row" className="grid grid-cols-4 gap-2.5">
              {deck.slice(rowIdx * 4, rowIdx * 4 + 4).map((card, colIdx) => {
                const idx = rowIdx * 4 + colIdx;
                const isUp = flipped.includes(idx) || matched.includes(idx);
                const isMatched = matched.includes(idx);
                return (
                  <div key={card.id} role="gridcell">
                    <button
                      type="button"
                      onClick={() => handleFlip(idx)}
                      aria-label={
                        isUp
                          ? `${t.arcade.memory.cardAria} ${idx + 1} — ${card.symbol}`
                          : `${t.arcade.memory.cardAria} ${idx + 1}`
                      }
                      aria-pressed={isUp}
                      className={`flex aspect-square w-full items-center justify-center rounded-xl border-2 text-3xl transition-all duration-150 touch-manipulation sm:text-4xl ${
                        isMatched
                          ? 'border-arcade-neon bg-arcade-lime/20 shadow-glowLime'
                          : isUp
                            ? 'border-arcade-blue bg-arcade-card shadow-glowBlue'
                            : 'border-arcade-border bg-arcade-bg/80 hover:border-arcade-blue/60 active:scale-95'
                      }`}
                    >
                      {isUp ? card.symbol : '?'}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {won && (
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-slate-950/85 p-6 text-center backdrop-blur-sm animate-popIn">
            <p className="font-display text-3xl font-bold text-arcade-neon">{t.arcade.memory.win}</p>
            <p className="mt-1 font-mono text-base text-slate-200">
              {moves} {t.arcade.memory.moves.toLowerCase()} · {elapsedSec}
              {t.app.seconds}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <ShareButton
                getText={() =>
                  buildMemoryShareText({ moves, seconds: elapsedSec, isDaily: dailyMode, uiLang: language })
                }
              />
              <button onClick={() => startNewGame(dailyMode)} className="btn-primary">
                <RotateCcw className="h-4 w-4" />
                {t.app.playAgain}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between text-sm text-slate-400">
        <button onClick={() => startNewGame(dailyMode)} className="btn-ghost text-sm">
          <RotateCcw className="h-4 w-4" />
          {t.arcade.newGame}
        </button>
        <span className="font-mono font-bold text-slate-200">
          {matched.length / 2}/{MEMORY_SYMBOLS.length} {t.arcade.memory.pairs} · {elapsedSec}
          {t.app.seconds}
        </span>
      </div>
    </div>
  );
}
