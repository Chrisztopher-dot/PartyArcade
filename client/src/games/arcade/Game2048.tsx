import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Calendar, Flame, Ghost, Link2, RotateCcw, Trophy, Undo2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShareButton } from '../../components/ShareButton';
import { useI18n } from '../../i18n/LanguageContext';
import { unlockAchievement } from '../../utils/achievements';
import {
  addRandomTile,
  canMove2048,
  getMaxTile,
  init2048Board,
  move2048,
  type Direction,
  type Grid,
} from '../../utils/arcadeLogic';
import {
  buildChallengeUrl,
  getDailyGhost,
  readChallengeFromLocation,
  saveDailyGhostIfBest,
  type GhostRun,
} from '../../utils/challengeReplay';
import { createSeededRng, getTodayKey, hashSeed } from '../../utils/dailySeed';
import { build2048ShareText } from '../../utils/shareText';
import { copyText } from '../../utils/clipboard';
import { soundManager } from '../../utils/soundManager';
import { getStreak, readJson, recordDailyCompletion, writeJson } from '../../utils/storage';

const BEST_KEY = 'partyarcade:2048:best';
const DAILY_STREAK_KEY = 'partyarcade:2048:dailyStreak';

function tileClass(value: number): string {
  const map: Record<number, string> = {
    0: 'bg-arcade-bg/70 border-arcade-border/40',
    2: 'bg-slate-800 text-slate-100 border-slate-500/70',
    4: 'bg-slate-700 text-sky-200 border-sky-400/60',
    8: 'bg-sky-600 text-white border-sky-400',
    16: 'bg-blue-600 text-white border-blue-400',
    32: 'bg-indigo-600 text-white border-indigo-400',
    64: 'bg-purple-600 text-white border-purple-400',
    128: 'bg-rose-500 text-white border-rose-300 shadow-glowCoral',
    256: 'bg-orange-500 text-slate-950 border-orange-300',
    512: 'bg-amber-400 text-slate-950 border-amber-200',
    1024: 'bg-lime-400 text-slate-950 border-lime-200 shadow-glowLime',
    2048: 'bg-arcade-neon text-slate-950 border-white shadow-glowLime',
  };
  return map[value] || 'bg-emerald-300 text-slate-950 border-white';
}

export function Game2048() {
  const { language, t } = useI18n();
  const initialChallenge = useRef(readChallengeFromLocation('2048'));
  const [challengeSeed, setChallengeSeed] = useState<string>(() => initialChallenge.current?.seed ?? getTodayKey());
  const [activeChallengeTarget, setActiveChallengeTarget] = useState<number | null>(
    () => initialChallenge.current?.targetScore ?? null
  );
  const [ghostTarget, setGhostTarget] = useState<number | null>(() => {
    if (initialChallenge.current) return initialChallenge.current.targetScore;
    return null;
  });
  const [dailyMode, setDailyMode] = useState(() => Boolean(initialChallenge.current));
  const runRngRef = useRef<(() => number) | null>(
    initialChallenge.current
      ? createSeededRng(hashSeed(`2048:moves:${initialChallenge.current.seed}`))
      : null
  );
  const [grid, setGrid] = useState<Grid>(() =>
    initialChallenge.current
      ? init2048Board(hashSeed(`2048:${initialChallenge.current.seed}`))
      : init2048Board()
  );
  const [score, setScore] = useState(0);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState<number>(() => readJson(BEST_KEY, 0));
  const [dailyGhost, setDailyGhost] = useState<GhostRun | null>(() =>
    getDailyGhost('2048', initialChallenge.current?.seed ?? getTodayKey())
  );
  const [challengeCopied, setChallengeCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const [streak, setStreak] = useState(() => getStreak(DAILY_STREAK_KEY));
  const [won, setWon] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [prevSnapshot, setPrevSnapshot] = useState<{ grid: Grid; score: number; moves: number } | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const gridRef = useRef<Grid>(grid);
  const scoreRef = useRef<number>(score);
  const movesRef = useRef<number>(moves);
  const bestRef = useRef<number>(best);
  gridRef.current = grid;
  scoreRef.current = score;
  movesRef.current = moves;
  bestRef.current = best;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const startNewGame = useCallback(
    (isDaily: boolean, options?: { resetToToday?: boolean }) => {
      setDailyMode(isDaily);
      const keepChallenge =
        isDaily && !options?.resetToToday && activeChallengeTarget !== null && Boolean(challengeSeed);
      const seedStr = keepChallenge ? challengeSeed : getTodayKey();
      setChallengeSeed(seedStr);
      if (!keepChallenge) {
        setActiveChallengeTarget(null);
      }
      const existingGhost = isDaily ? getDailyGhost('2048', seedStr) : null;
      setDailyGhost(existingGhost);
      setGhostTarget(
        keepChallenge
          ? activeChallengeTarget
          : isDaily && existingGhost
            ? existingGhost.score
            : null
      );
      const seed = isDaily ? hashSeed(`2048:${seedStr}`) : undefined;
      runRngRef.current = isDaily ? createSeededRng(hashSeed(`2048:moves:${seedStr}`)) : null;
      const freshGrid = init2048Board(seed);
      gridRef.current = freshGrid;
      scoreRef.current = 0;
      movesRef.current = 0;
      setGrid(freshGrid);
      setScore(0);
      setMoves(0);
      setPrevSnapshot(null);
      setWon(false);
      setKeepPlaying(false);
      setGameOver(false);
      soundManager.click();
    },
    [activeChallengeTarget, challengeSeed]
  );

  const handleCopyChallenge = async () => {
    const runScore = Math.max(score, dailyGhost?.score ?? 0);
    if (runScore <= 0) return;
    const url = buildChallengeUrl({
      game: '2048',
      seed: dailyMode ? challengeSeed : getTodayKey(),
      score: runScore,
      dateKey: dailyMode ? challengeSeed : getTodayKey(),
      meta: { maxTile: Math.max(getMaxTile(grid), dailyGhost?.meta.maxTile ?? 0), moves },
      savedAt: Date.now(),
    });
    const ok = await copyText(url);
    if (ok) {
      setChallengeCopied(true);
      soundManager.correct();
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setChallengeCopied(false);
      }, 1800);
    }
  };

  const handleUndo = useCallback(() => {
    if (!prevSnapshot || (won && !keepPlaying)) return;
    gridRef.current = prevSnapshot.grid;
    scoreRef.current = prevSnapshot.score;
    movesRef.current = prevSnapshot.moves;
    setGrid(prevSnapshot.grid);
    setScore(prevSnapshot.score);
    setMoves(prevSnapshot.moves);
    setPrevSnapshot(null);
    setGameOver(false);
    if (getMaxTile(prevSnapshot.grid) < 2048) {
      setWon(false);
    }
    soundManager.click();
  }, [keepPlaying, prevSnapshot, won]);

  const handleMove = useCallback(
    (dir: Direction) => {
      if (gameOver || (won && !keepPlaying)) return;

      const prevGrid = gridRef.current;
      const result = move2048(prevGrid, dir);
      if (!result.moved) return;

      const prevScore = scoreRef.current;
      const prevMoves = movesRef.current;
      const nextGrid = addRandomTile(result.grid, runRngRef.current ?? Math.random);
      const nextScore = prevScore + result.gained;
      const nextMoves = prevMoves + 1;
      const maxTile = getMaxTile(nextGrid);

      gridRef.current = nextGrid;
      scoreRef.current = nextScore;
      movesRef.current = nextMoves;

      setPrevSnapshot({ grid: prevGrid, score: prevScore, moves: prevMoves });
      setGrid(nextGrid);
      setScore(nextScore);
      setMoves(nextMoves);

      if (result.merged) soundManager.merge();
      else soundManager.click();

      if (nextScore > bestRef.current) {
        bestRef.current = nextScore;
        setBest(nextScore);
        writeJson(BEST_KEY, nextScore);
      }

      if (maxTile >= 256) {
        unlockAchievement('tile_master');
      }
      if (dailyMode && maxTile >= 128) {
        const updated = recordDailyCompletion(DAILY_STREAK_KEY);
        setStreak(updated);
        unlockAchievement('daily_streaker');
      }
      if (dailyMode) {
        const res = saveDailyGhostIfBest({
          game: '2048',
          seed: challengeSeed,
          score: nextScore,
          dateKey: challengeSeed,
          meta: { maxTile, moves: nextMoves },
          savedAt: Date.now(),
        });
        if (res.saved) setDailyGhost(res.best);
      }
      if (maxTile >= 2048 && !won) {
        setWon(true);
        soundManager.fanfare();
      }
      if (!canMove2048(nextGrid)) {
        setGameOver(true);
        soundManager.wrong();
      }
    },
    [challengeSeed, dailyMode, gameOver, keepPlaying, won]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const keyMap: Record<string, Direction> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
        a: 'left',
        A: 'left',
        d: 'right',
        D: 'right',
        w: 'up',
        W: 'up',
        s: 'down',
        S: 'down',
      };
      const dir = keyMap[e.key];
      if (!dir) return;
      e.preventDefault();
      handleMove(dir);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleMove, handleUndo]);

  const onTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStart.current.x;
    const dy = touch.clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) handleMove(dx > 0 ? 'right' : 'left');
    else handleMove(dy > 0 ? 'down' : 'up');
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.g2048.title}</h1>
          <p className="text-sm text-slate-400">
            {dailyMode ? t.arcade.g2048.dailyInfo : t.arcade.g2048.hint}
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-xl border border-arcade-border bg-arcade-card p-1">
          <button
            aria-pressed={!dailyMode}
            onClick={() => startNewGame(false, { resetToToday: true })}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              !dailyMode ? 'bg-arcade-blue text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            {t.arcade.freePlay}
          </button>
          <button
            aria-pressed={dailyMode}
            onClick={() => startNewGame(true, { resetToToday: true })}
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
        <div className="glass-panel px-3 py-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t.app.score}</p>
          <p className="font-mono text-xl font-bold text-arcade-blue">{score}</p>
        </div>
        <div className="glass-panel px-3 py-2.5 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <Trophy className="h-3 w-3 text-arcade-gold" />
            {t.app.best}
          </p>
          <p className="font-mono text-xl font-bold text-arcade-gold">{best}</p>
        </div>
        <div className="glass-panel px-3 py-2.5 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <Flame className="h-3 w-3 text-arcade-coral" />
            {t.app.streak}
          </p>
          <p className="font-mono text-xl font-bold text-arcade-coral">{streak.current}</p>
        </div>
      </div>

      {(ghostTarget !== null || dailyMode) && (
        <div
          aria-live="polite"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-arcade-purple/40 bg-arcade-purple/10 px-3.5 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-purple-200">
            <Ghost className="h-4 w-4 text-arcade-purple" />
            {ghostTarget !== null
              ? score > ghostTarget
                ? `${t.arcade.ghostBeaten} (${ghostTarget})`
                : `${t.arcade.ghostTarget}: ${ghostTarget}`
              : `${t.arcade.bestToday}: ${dailyGhost?.score ?? 0}`}
          </span>
          {(score > 0 || (dailyGhost?.score ?? 0) > 0) && (
            <button
              type="button"
              onClick={() => void handleCopyChallenge()}
              className="inline-flex items-center gap-1 rounded-lg border border-arcade-purple/50 bg-arcade-bg px-2.5 py-1 text-[11px] font-bold text-white hover:border-arcade-neon"
            >
              <Link2 className="h-3 w-3 text-arcade-neon" />
              {challengeCopied ? t.arcade.challengeCopied : t.arcade.challengeFriend}
            </button>
          )}
        </div>
      )}

      <div
        className="relative glass-panel p-3 touch-none select-none"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        role="application"
        aria-label={t.arcade.g2048.boardAria}
      >
        <div className="grid grid-cols-4 gap-2.5">
          {grid.flatMap((row, r) =>
            row.map((value, c) => (
              <div
                key={`${r}-${c}`}
                className={`flex aspect-square items-center justify-center rounded-xl border-2 font-display text-2xl font-bold sm:text-3xl ${tileClass(value)}`}
              >
                {value > 0 ? value : ''}
              </div>
            ))
          )}
        </div>

        {(gameOver || (won && !keepPlaying)) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-slate-950/85 p-6 text-center backdrop-blur-sm animate-popIn">
            <p className="font-display text-3xl font-bold text-white">
              {gameOver ? t.arcade.g2048.gameOver : t.arcade.g2048.youWon}
            </p>
            <p className="mt-1 font-mono text-lg text-arcade-blue">
              {t.app.score}: {score} · {t.arcade.g2048.moves}: {moves}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <ShareButton
                getText={() =>
                  build2048ShareText({
                    score,
                    maxTile: getMaxTile(grid),
                    moves,
                    isDaily: dailyMode,
                    uiLang: language,
                  })
                }
              />
              {won && !gameOver && (
                <button onClick={() => setKeepPlaying(true)} className="btn-lime">
                  {t.arcade.g2048.keepPlaying}
                </button>
              )}
              <button onClick={() => startNewGame(dailyMode)} className="btn-primary">
                <RotateCcw className="h-4 w-4" />
                {t.app.playAgain}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Accessible directional controls & restart */}
      <div className="mt-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button onClick={() => startNewGame(dailyMode)} className="btn-ghost text-sm">
            <RotateCcw className="h-4 w-4" />
            {t.arcade.newGame}
          </button>
          <button
            onClick={handleUndo}
            disabled={!prevSnapshot}
            className="btn-ghost px-3 text-sm"
            aria-label={t.app.undo}
            title={`${t.app.undo} (Ctrl+Z)`}
          >
            <Undo2 className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t.arcade.g2048.controlsAria}>
          <div />
          <button
            onClick={() => handleMove('up')}
            className="btn-ghost p-2.5"
            aria-label={t.arcade.g2048.up}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <div />
          <button
            onClick={() => handleMove('left')}
            className="btn-ghost p-2.5"
            aria-label={t.arcade.g2048.left}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => handleMove('down')}
            className="btn-ghost p-2.5"
            aria-label={t.arcade.g2048.down}
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            onClick={() => handleMove('right')}
            className="btn-ghost p-2.5"
            aria-label={t.arcade.g2048.right}
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
