import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Play, RotateCcw, Trophy } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import {
  isOppositeDir,
  SNAKE_SIZE,
  spawnFood,
  stepSnake,
  type Point,
  type SnakeDir,
} from '../../utils/advancedGames';
import { soundManager } from '../../utils/soundManager';
import { readJson, writeJson } from '../../utils/storage';

const BEST_KEY = 'partyarcade:snake:best';
const INITIAL_SNAKE: Point[] = [
  { x: 8, y: 8 },
  { x: 7, y: 8 },
  { x: 6, y: 8 },
];

export function SnakeGame() {
  const { t } = useI18n();
  const [status, setStatus] = useState<'idle' | 'playing' | 'dead' | 'won'>('idle');
  const [snake, setSnake] = useState<Point[]>(INITIAL_SNAKE);
  const [food, setFood] = useState<Point>({ x: 12, y: 8 });
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => readJson(BEST_KEY, 0));
  const [wrapWalls, setWrapWalls] = useState(true);
  const dirRef = useRef<SnakeDir>('right');
  const nextDirRef = useRef<SnakeDir>('right');
  const snakeRef = useRef<Point[]>(INITIAL_SNAKE);
  const foodRef = useRef<Point>(food);
  const scoreRef = useRef<number>(score);
  const bestRef = useRef<number>(best);
  const wrapWallsRef = useRef<boolean>(wrapWalls);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  snakeRef.current = snake;
  foodRef.current = food;
  scoreRef.current = score;
  bestRef.current = best;
  wrapWallsRef.current = wrapWalls;

  const startGame = useCallback(() => {
    const initialFood = spawnFood(INITIAL_SNAKE);
    dirRef.current = 'right';
    nextDirRef.current = 'right';
    snakeRef.current = INITIAL_SNAKE;
    foodRef.current = initialFood;
    scoreRef.current = 0;
    setSnake(INITIAL_SNAKE);
    setFood(initialFood);
    setScore(0);
    setStatus('playing');
    soundManager.click();
  }, []);

  const queueDir = useCallback((dir: SnakeDir) => {
    if (!isOppositeDir(dirRef.current, dir)) {
      nextDirRef.current = dir;
    }
  }, []);

  const speedMs = Math.max(85, 165 - Math.floor(score / 3) * 8);

  useEffect(() => {
    if (status !== 'playing') return;
    const id = window.setInterval(() => {
      dirRef.current = nextDirRef.current;
      const res = stepSnake({
        snake: snakeRef.current,
        dir: dirRef.current,
        food: foodRef.current,
        wrapWalls: wrapWallsRef.current,
      });
      if (res.dead) {
        setStatus('dead');
        soundManager.wrong();
        return;
      }
      snakeRef.current = res.snake;
      setSnake(res.snake);
      if (res.ate) {
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        if (nextScore > bestRef.current) {
          bestRef.current = nextScore;
          setBest(nextScore);
          writeJson(BEST_KEY, nextScore);
        }
        if (res.snake.length >= SNAKE_SIZE * SNAKE_SIZE) {
          setStatus('won');
          soundManager.fanfare();
          return;
        }
        const nextFood = spawnFood(res.snake);
        foodRef.current = nextFood;
        soundManager.merge();
        setFood(nextFood);
      }
    }, speedMs);
    return () => window.clearInterval(id);
  }, [speedMs, status]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const map: Record<string, SnakeDir> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
        w: 'up',
        W: 'up',
        s: 'down',
        S: 'down',
        a: 'left',
        A: 'left',
        d: 'right',
        D: 'right',
      };
      const dir = map[e.key];
      if (!dir) return;
      e.preventDefault();
      queueDir(dir);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queueDir]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const dx = e.changedTouches[0].clientX - touchStart.current.x;
    const dy = e.changedTouches[0].clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
    if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 'right' : 'left');
    else queueDir(dy > 0 ? 'down' : 'up');
  };

  const snakeSet = new Set(snake.map((p) => `${p.x},${p.y}`));
  const headKey = `${snake[0].x},${snake[0].y}`;
  const foodKey = `${food.x},${food.y}`;

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.snake.title}</h1>
          <p className="text-sm text-slate-400">{t.arcade.snake.hint}</p>
        </div>
        <button
          aria-pressed={wrapWalls}
          onClick={() => setWrapWalls((w) => !w)}
          className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
            wrapWalls
              ? 'border-arcade-neon/60 bg-arcade-neon/15 text-arcade-neon'
              : 'border-arcade-coral/60 bg-arcade-coral/15 text-arcade-coral'
          }`}
        >
          {wrapWalls ? t.arcade.snake.wrapOn : t.arcade.snake.wrapOff}
        </button>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2">
        <div className="glass-panel py-2 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.app.score}</p>
          <p className="font-mono text-xl font-bold text-arcade-neon">{score}</p>
        </div>
        <div className="glass-panel py-2 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase text-slate-400">
            <Trophy className="h-3 w-3 text-arcade-gold" />
            {t.app.best}
          </p>
          <p className="font-mono text-xl font-bold text-arcade-gold">{best}</p>
        </div>
      </div>

      <div
        className="relative glass-panel p-2 touch-none select-none"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        role="application"
        aria-label={t.arcade.snake.boardAria}
      >
        <div
          className="grid gap-[2px] rounded-xl bg-arcade-bg p-1"
          style={{ gridTemplateColumns: `repeat(${SNAKE_SIZE}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: SNAKE_SIZE * SNAKE_SIZE }).map((_, idx) => {
            const x = idx % SNAKE_SIZE;
            const y = Math.floor(idx / SNAKE_SIZE);
            const key = `${x},${y}`;
            const isHead = key === headKey;
            const isBody = snakeSet.has(key);
            const isFood = key === foodKey;
            return (
              <div
                key={key}
                className={`aspect-square rounded-[3px] ${
                  isHead
                    ? 'bg-arcade-neon shadow-glowLime'
                    : isBody
                      ? 'bg-arcade-lime/80'
                      : isFood
                        ? 'rounded-full bg-arcade-coral shadow-glowCoral'
                        : 'bg-slate-900/70'
                }`}
              />
            );
          })}
        </div>

        {status !== 'playing' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-slate-950/80 p-6 text-center backdrop-blur-sm">
            {(status === 'dead' || status === 'won') && (
              <>
                <p
                  className={`font-display text-3xl font-bold ${
                    status === 'won' ? 'text-arcade-neon' : 'text-arcade-coral'
                  }`}
                >
                  {status === 'won' ? t.arcade.memory.win : t.arcade.snake.gameOver}
                </p>
                <p className="mt-1 font-mono text-lg text-white">
                  {t.app.score}: {score}
                </p>
              </>
            )}
            <button onClick={startGame} className="btn-lime mt-4 px-7 py-3">
              {status === 'idle' ? <Play className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
              {status === 'idle' ? t.home.playNow : t.app.playAgain}
            </button>
          </div>
        )}
      </div>

      {/* Touch / A11y D-Pad */}
      <div className="mt-4 flex items-center justify-between">
        <button onClick={startGame} className="btn-ghost text-sm">
          <RotateCcw className="h-4 w-4" />
          {t.arcade.newGame}
        </button>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t.arcade.snake.controlsAria}>
          <div />
          <button onClick={() => queueDir('up')} className="btn-ghost p-2.5" aria-label={t.arcade.g2048.up}>
            <ArrowUp className="h-4 w-4" />
          </button>
          <div />
          <button onClick={() => queueDir('left')} className="btn-ghost p-2.5" aria-label={t.arcade.g2048.left}>
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button onClick={() => queueDir('down')} className="btn-ghost p-2.5" aria-label={t.arcade.g2048.down}>
            <ArrowDown className="h-4 w-4" />
          </button>
          <button onClick={() => queueDir('right')} className="btn-ghost p-2.5" aria-label={t.arcade.g2048.right}>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
