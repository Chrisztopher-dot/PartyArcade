import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Calendar, Flame, RotateCcw, Trophy, Undo2 } from 'lucide-react';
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
import { getTodayKey, hashSeed } from '../../utils/dailySeed';
import { build2048ShareText } from '../../utils/shareText';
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
  const { t } = useI18n();
  const [dailyMode, setDailyMode] = useState(false);
  const [grid, setGrid] = useState<Grid>(() => init2048Board());
  const [score, setScore] = useState(0);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState<number>(() => readJson(BEST_KEY, 0));
  const [streak, setStreak] = useState(() => getStreak(DAILY_STREAK_KEY));
  const [won, setWon] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [prevSnapshot, setPrevSnapshot] = useState<{ grid: Grid; score: number; moves: number } | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const startNewGame = useCallback((isDaily: boolean) => {
    setDailyMode(isDaily);
    const seed = isDaily ? hashSeed(`2048:${getTodayKey()}`) : undefined;
    setGrid(init2048Board(seed));
    setScore(0);
    setMoves(0);
    setPrevSnapshot(null);
    setWon(false);
    setKeepPlaying(false);
    setGameOver(false);
    soundManager.click();
  }, []);

  const handleUndo = useCallback(() => {
    if (!prevSnapshot) return;
    setGrid(prevSnapshot.grid);
    setScore(prevSnapshot.score);
    setMoves(prevSnapshot.moves);
    setPrevSnapshot(null);
    setGameOver(false);
    soundManager.click();
  }, [prevSnapshot]);

  const handleMove = useCallback(
    (dir: Direction) => {
      if (gameOver || (won && !keepPlaying)) return;

      setGrid((prev) => {
        const result = move2048(prev, dir);
        if (!result.moved) return prev;

        setPrevSnapshot({ grid: prev, score, moves });
        const nextGrid = addRandomTile(result.grid);
        const maxTile = getMaxTile(nextGrid);

        if (result.merged) soundManager.merge();
        else soundManager.click();

        setMoves((m) => m + 1);
        setScore((s) => {
          const nextScore = s + result.gained;
          setBest((prevBest) => {
            if (nextScore > prevBest) {
              writeJson(BEST_KEY, nextScore);
              return nextScore;
            }
            return prevBest;
          });
          return nextScore;
        });

        if (maxTile >= 256) {
          unlockAchievement('tile_master');
        }
        if (dailyMode && maxTile >= 128) {
          const updated = recordDailyCompletion(DAILY_STREAK_KEY);
          setStreak(updated);
          unlockAchievement('daily_streaker');
        }
        if (maxTile >= 2048 && !won) {
          setWon(true);
          soundManager.fanfare();
        }
        if (!canMove2048(nextGrid)) {
          setGameOver(true);
          soundManager.wrong();
        }

        return nextGrid;
      });
    },
    [dailyMode, gameOver, keepPlaying, moves, score, won]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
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

      <div
        className="relative glass-panel p-3 touch-none select-none"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        role="application"
        aria-label="2048 game board"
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
              {won ? t.arcade.g2048.youWon : t.arcade.g2048.gameOver}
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

        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Direction controls">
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
