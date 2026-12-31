import { Bomb, Flag, RotateCcw, Timer } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import {
  createEmptyMineBoard,
  isMineBoardWon,
  populateMines,
  revealMineCell,
  type MineBoard,
} from '../../utils/advancedGames';
import { soundManager } from '../../utils/soundManager';

const NUM_COLORS: Record<number, string> = {
  1: 'text-sky-400',
  2: 'text-lime-400',
  3: 'text-rose-400',
  4: 'text-purple-400',
  5: 'text-amber-400',
  6: 'text-cyan-300',
  7: 'text-pink-400',
  8: 'text-slate-200',
};

export function MinesweeperGame() {
  const { t } = useI18n();
  const [size, setSize] = useState<8 | 10>(8);
  const mineCount = size === 8 ? 10 : 16;
  const [board, setBoard] = useState<MineBoard>(() => createEmptyMineBoard(8));
  const [initialized, setInitialized] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [flagMode, setFlagMode] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const reset = useCallback((nextSize: 8 | 10 = size) => {
    setSize(nextSize);
    setBoard(createEmptyMineBoard(nextSize));
    setInitialized(false);
    setStatus('playing');
    setSeconds(0);
    setFlagMode(false);
    soundManager.click();
  }, [size]);

  useEffect(() => {
    if (!initialized || status !== 'playing') return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [initialized, status]);

  const toggleFlag = (r: number, c: number) => {
    if (status !== 'playing' || board[r][c].revealed) return;
    soundManager.click();
    setBoard((prev) =>
      prev.map((row, ri) =>
        row.map((cell, ci) =>
          ri === r && ci === c ? { ...cell, flagged: !cell.flagged } : cell
        )
      )
    );
  };

  const handleCellClick = (r: number, c: number) => {
    if (status !== 'playing') return;
    if (flagMode) {
      toggleFlag(r, c);
      return;
    }
    if (board[r][c].flagged || board[r][c].revealed) return;

    let working = board;
    if (!initialized) {
      const generated = populateMines(size, mineCount, r, c);
      working = generated.map((row, ri) =>
        row.map((cell, ci) => ({
          ...cell,
          flagged: !(ri === r && ci === c) && board[ri][ci].flagged,
        }))
      );
      setInitialized(true);
    }

    const res = revealMineCell(working, r, c);
    if (res.hitMine) {
      // Reveal all mines on loss
      const revealedAll = res.board.map((row) =>
        row.map((cell) => (cell.isMine ? { ...cell, revealed: true } : cell))
      );
      setBoard(revealedAll);
      setStatus('lost');
      soundManager.wrong();
      return;
    }

    setBoard(res.board);
    if (isMineBoardWon(res.board)) {
      setStatus('won');
      soundManager.fanfare();
    } else {
      soundManager.pop();
    }
  };

  const handleRightClick = (e: React.MouseEvent, r: number, c: number) => {
    e.preventDefault();
    toggleFlag(r, c);
  };

  const flagsUsed = board.flat().filter((c) => c.flagged).length;

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.mines.title}</h1>
          <p className="text-sm text-slate-400">{t.arcade.mines.hint}</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-arcade-border bg-arcade-card p-1">
          {([8, 10] as const).map((sz) => (
            <button
              key={sz}
              onClick={() => reset(sz)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                size === sz ? 'bg-arcade-blue text-slate-950' : 'text-slate-300'
              }`}
            >
              {sz}×{sz}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="glass-panel flex items-center gap-2 px-3 py-2 font-mono text-sm font-bold text-arcade-coral">
          <Bomb className="h-4 w-4" />
          {mineCount - flagsUsed}
        </div>
        <button
          aria-pressed={flagMode}
          onClick={() => setFlagMode((f) => !f)}
          className={`rounded-xl border px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 ${
            flagMode
              ? 'border-arcade-gold bg-arcade-gold/20 text-arcade-gold'
              : 'border-arcade-border bg-arcade-card text-slate-300'
          }`}
        >
          <Flag className="h-3.5 w-3.5" />
          {flagMode ? t.arcade.mines.flagOn : t.arcade.mines.flagOff}
        </button>
        <div className="glass-panel flex items-center gap-1.5 px-3 py-2 font-mono text-sm font-bold text-arcade-blue">
          <Timer className="h-4 w-4" />
          {seconds}
          {t.app.seconds}
        </div>
      </div>

      <div className="relative glass-panel p-2.5" role="grid" aria-label={t.arcade.mines.gridAria}>
        <div className="space-y-1">
          {board.map((row, r) => (
            <div
              key={r}
              role="row"
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
            >
              {row.map((cell, c) => {
                const stateSuffix = cell.revealed
                  ? cell.isMine
                    ? ' 💣'
                    : cell.adjacent > 0
                      ? ` (${cell.adjacent})`
                      : ''
                  : cell.flagged
                    ? ' 🚩'
                    : '';
                return (
                  <div key={`${r}-${c}`} role="gridcell">
                    <button
                      type="button"
                      onClick={() => handleCellClick(r, c)}
                      onContextMenu={(e) => handleRightClick(e, r, c)}
                      aria-label={`${t.arcade.mines.cellAria} ${r + 1},${c + 1}${stateSuffix}`}
                      className={`flex aspect-square w-full items-center justify-center rounded-md border font-mono text-xs sm:text-sm font-bold touch-manipulation transition-colors ${
                        cell.revealed
                          ? cell.isMine
                            ? 'border-arcade-coral bg-arcade-coral/30 text-white'
                            : 'border-arcade-border/40 bg-arcade-bg/70'
                          : 'border-arcade-border bg-arcade-card hover:border-arcade-blue/60 active:scale-95'
                      } ${cell.revealed && cell.adjacent > 0 ? NUM_COLORS[cell.adjacent] : ''}`}
                    >
                      {cell.revealed
                        ? cell.isMine
                          ? '💣'
                          : cell.adjacent > 0
                            ? cell.adjacent
                            : ''
                        : cell.flagged
                          ? '🚩'
                          : ''}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {status !== 'playing' && (
          <div className="mt-3 rounded-xl border p-3 text-center animate-popIn bg-arcade-surface border-arcade-border">
            <p className={`font-display text-xl font-bold ${status === 'won' ? 'text-arcade-neon' : 'text-arcade-coral'}`}>
              {status === 'won' ? t.arcade.mines.win : t.arcade.mines.lose}
            </p>
            <button onClick={() => reset(size)} className="btn-primary mt-2 py-2 text-sm">
              <RotateCcw className="h-4 w-4" />
              {t.app.playAgain}
            </button>
          </div>
        )}
      </div>

      <div className="mt-4 flex justify-center">
        <button onClick={() => reset(size)} className="btn-ghost text-sm">
          <RotateCcw className="h-4 w-4" />
          {t.arcade.newGame}
        </button>
      </div>
    </div>
  );
}
