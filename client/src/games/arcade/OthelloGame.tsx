import { Cpu, Lightbulb, RotateCcw, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import { computeOthelloAiMove, loadOthelloWasm, type OthelloAiResult } from '../../utils/othelloEngine';
import {
  applyOthelloMove,
  countOthelloDiscs,
  createOthelloBoard,
  getLegalOthelloMoves,
  type OthelloBoard,
} from '../../utils/othelloLogic';
import { soundManager } from '../../utils/soundManager';

export function OthelloGame() {
  const { t } = useI18n();
  const [board, setBoard] = useState<OthelloBoard>(() => createOthelloBoard());
  const [turn, setTurn] = useState<1 | 2>(1);
  const [mode, setMode] = useState<'ai' | 'pvp'>('ai');
  const [depth, setDepth] = useState<1 | 3 | 5>(3);
  const [showHints, setShowHints] = useState(true);
  const [gameOver, setGameOver] = useState(false);
  const [passNotice, setPassNotice] = useState<1 | 2 | null>(null);
  const [thinking, setThinking] = useState(false);
  const [aiStats, setAiStats] = useState<OthelloAiResult | null>(null);
  const [wasmActive, setWasmActive] = useState(false);
  const [lastMove, setLastMove] = useState<[number, number] | null>(null);

  const gameGenRef = useRef(0);
  const aiTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void loadOthelloWasm().then((w) => setWasmActive(Boolean(w)));
    return () => {
      gameGenRef.current += 1;
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, []);

  const counts = useMemo(() => countOthelloDiscs(board), [board]);
  const legalMoves = useMemo(() => (gameOver ? [] : getLegalOthelloMoves(board, turn)), [board, turn, gameOver]);
  const legalMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of legalMoves) map.set(`${m.row}:${m.col}`, m.flips);
    return map;
  }, [legalMoves]);

  const reset = useCallback(() => {
    gameGenRef.current += 1;
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    setBoard(createOthelloBoard());
    setTurn(1);
    setGameOver(false);
    setPassNotice(null);
    setThinking(false);
    setAiStats(null);
    setLastMove(null);
    soundManager.click();
  }, []);

  const finishIfNoMoves = useCallback((nextBoard: OthelloBoard, nextPlayer: 1 | 2): { nextTurn: 1 | 2; passed: 1 | 2 | null; ended: boolean } => {
    if (getLegalOthelloMoves(nextBoard, nextPlayer).length > 0) {
      return { nextTurn: nextPlayer, passed: null, ended: false };
    }
    const other: 1 | 2 = nextPlayer === 1 ? 2 : 1;
    if (getLegalOthelloMoves(nextBoard, other).length > 0) {
      return { nextTurn: other, passed: nextPlayer, ended: false };
    }
    return { nextTurn: nextPlayer, passed: null, ended: true };
  }, []);

  const scheduleAiTurn = useCallback(
    (currentBoard: OthelloBoard, currentGen: number) => {
      setThinking(true);
      aiTimerRef.current = window.setTimeout(() => {
        void (async () => {
          const result = await computeOthelloAiMove(currentBoard, depth, 2);
          if (gameGenRef.current !== currentGen) return;
          setAiStats(result);
          if (result.pass || result.row < 0) {
            setPassNotice(2);
            const check = finishIfNoMoves(currentBoard, 1);
            if (check.ended) {
              setGameOver(true);
              soundManager.fanfare();
            } else {
              setTurn(1);
            }
            setThinking(false);
            return;
          }
          let applied = applyOthelloMove(currentBoard, result.row, result.col, 2);
          let moveCoords: [number, number] = [result.row, result.col];
          if (!applied) {
            const fallbackMoves = getLegalOthelloMoves(currentBoard, 2);
            if (fallbackMoves.length > 0) {
              moveCoords = [fallbackMoves[0].row, fallbackMoves[0].col];
              applied = applyOthelloMove(currentBoard, moveCoords[0], moveCoords[1], 2);
            }
          }
          if (!applied) {
            const check = finishIfNoMoves(currentBoard, 1);
            if (check.ended) setGameOver(true);
            else setTurn(1);
            setThinking(false);
            return;
          }
          setBoard(applied.board);
          setLastMove(moveCoords);
          soundManager.pop();
          const check = finishIfNoMoves(applied.board, 1);
          setPassNotice(check.passed);
          if (check.ended) {
            setGameOver(true);
            setThinking(false);
            soundManager.fanfare();
          } else if (check.nextTurn === 2) {
            // AI moves again if human has no valid moves
            scheduleAiTurn(applied.board, currentGen);
          } else {
            setTurn(1);
            setThinking(false);
          }
        })();
      }, 240);
    },
    [depth, finishIfNoMoves]
  );

  const handleCellClick = (row: number, col: number) => {
    if (gameOver || thinking) return;
    if (mode === 'ai' && turn !== 1) return;
    const applied = applyOthelloMove(board, row, col, turn);
    if (!applied) return;

    setBoard(applied.board);
    setLastMove([row, col]);
    soundManager.pop();

    const nextPlayer: 1 | 2 = turn === 1 ? 2 : 1;
    const check = finishIfNoMoves(applied.board, nextPlayer);
    setPassNotice(check.passed);

    if (check.ended) {
      setGameOver(true);
      soundManager.fanfare();
      return;
    }

    setTurn(check.nextTurn);
    if (mode === 'ai' && check.nextTurn === 2) {
      scheduleAiTurn(applied.board, gameGenRef.current);
    }
  };

  const winnerLabel = gameOver
    ? counts.p1 > counts.p2
      ? t.arcade.othello.p1Wins
      : counts.p2 > counts.p1
        ? mode === 'ai'
          ? t.arcade.othello.aiWins
          : t.arcade.othello.p2Wins
        : t.arcade.othello.draw
    : null;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="text-center">
        <h1 className="font-display text-3xl font-bold text-white">{t.arcade.othello.title}</h1>
        <p className="mt-1 text-sm text-slate-300">{t.arcade.othello.hint}</p>
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-3 py-0.5 text-xs font-semibold text-amber-300">
          <Cpu className="h-3.5 w-3.5" />
          {wasmActive ? t.arcade.othello.wasmBadge : t.arcade.othello.tsFallbackBadge}
        </p>
      </div>

      {/* Mode & Difficulty controls */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('ai');
              reset();
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === 'ai' ? 'bg-arcade-blue text-slate-950' : 'bg-arcade-card text-slate-300'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            {t.arcade.othello.vsAi}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('pvp');
              reset();
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === 'pvp' ? 'bg-arcade-coral text-slate-950' : 'bg-arcade-card text-slate-300'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t.arcade.othello.local2p}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'ai' && (
            <div className="flex items-center gap-1 rounded-xl border border-arcade-border bg-arcade-bg p-0.5">
              {([
                { d: 1 as const, label: t.arcade.othello.easy },
                { d: 3 as const, label: t.arcade.othello.medium },
                { d: 5 as const, label: t.arcade.othello.hard },
              ]).map((opt) => (
                <button
                  key={opt.d}
                  type="button"
                  onClick={() => setDepth(opt.d)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                    depth === opt.d ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            aria-pressed={showHints}
            onClick={() => {
              soundManager.click();
              setShowHints((v) => !v);
            }}
            className={`btn-ghost px-2.5 py-1.5 text-xs ${showHints ? 'border-arcade-neon/60 text-arcade-neon' : ''}`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            {t.arcade.othello.hints}
          </button>

          <button type="button" onClick={reset} className="btn-ghost px-2.5 py-1.5 text-xs">
            <RotateCcw className="h-3.5 w-3.5" />
            {t.arcade.newGame}
          </button>
        </div>
      </div>

      {/* Score & Turn Status */}
      <div className="grid grid-cols-3 items-center gap-2 text-center" aria-live="polite">
        <div
          className={`rounded-2xl border-2 px-3 py-2 transition-colors ${
            turn === 1 && !gameOver ? 'border-arcade-blue bg-arcade-blue/15' : 'border-arcade-border bg-arcade-card/60'
          }`}
        >
          <p className="text-[11px] font-bold text-arcade-blue">● {t.arcade.othello.p1}</p>
          <p className="font-mono text-2xl font-bold text-white">{counts.p1}</p>
        </div>

        <div className="text-xs font-bold text-slate-300">
          {gameOver ? (
            <span className="font-display text-sm text-arcade-neon">{winnerLabel}</span>
          ) : thinking ? (
            <span className="text-amber-300">{t.arcade.othello.thinking}</span>
          ) : (
            <span>
              {passNotice
                ? `${passNotice === 1 ? t.arcade.othello.p1 : mode === 'ai' ? t.arcade.othello.ai : t.arcade.othello.p2} ${t.arcade.othello.passed} · `
                : ''}
              {turn === 1 ? t.arcade.othello.turnP1 : mode === 'ai' ? t.arcade.othello.turnAi : t.arcade.othello.turnP2}
            </span>
          )}
        </div>

        <div
          className={`rounded-2xl border-2 px-3 py-2 transition-colors ${
            turn === 2 && !gameOver ? 'border-arcade-coral bg-arcade-coral/15' : 'border-arcade-border bg-arcade-card/60'
          }`}
        >
          <p className="text-[11px] font-bold text-arcade-coral">
            ◆ {mode === 'ai' ? t.arcade.othello.ai : t.arcade.othello.p2}
          </p>
          <p className="font-mono text-2xl font-bold text-white">{counts.p2}</p>
        </div>
      </div>

      {/* 8x8 Board */}
      <div className="rounded-3xl border-2 border-emerald-500/40 bg-emerald-950/70 p-2 sm:p-3 shadow-2xl">
        <div
          role="grid"
          aria-label={t.arcade.othello.title}
          className="space-y-1 sm:space-y-1.5"
        >
          {board.map((row, r) => (
            <div key={r} role="row" className="grid grid-cols-8 gap-1 sm:gap-1.5">
              {row.map((cell, c) => {
                const flipCount = legalMap.get(`${r}:${c}`);
                const isHint = showHints && flipCount !== undefined && !(mode === 'ai' && turn === 2);
                const isLast = lastMove && lastMove[0] === r && lastMove[1] === c;
                const disabled = gameOver || thinking || flipCount === undefined || (mode === 'ai' && turn === 2);

                return (
                  <div key={`${r}-${c}`} role="gridcell">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleCellClick(r, c)}
                      aria-label={`${t.arcade.othello.cellLabel} ${r + 1},${c + 1}${cell === 1 ? ' ●' : cell === 2 ? ' ◆' : isHint ? ` (+${flipCount})` : ''}`}
                      className={`relative flex aspect-square w-full items-center justify-center rounded-lg border transition-all ${
                        isLast
                          ? 'border-arcade-gold bg-emerald-800/80'
                          : isHint
                            ? 'border-arcade-neon/60 bg-emerald-900/90 hover:bg-emerald-800 cursor-pointer'
                            : 'border-emerald-700/40 bg-emerald-900/65'
                      } disabled:cursor-default`}
                    >
                      {cell === 1 && (
                        <span className="flex h-[78%] w-[78%] items-center justify-center rounded-full border-2 border-white/80 bg-arcade-blue text-[10px] font-bold text-slate-950 shadow-glowBlue sm:text-xs">
                          ●
                        </span>
                      )}
                      {cell === 2 && (
                        <span className="flex h-[78%] w-[78%] items-center justify-center rounded-full border-2 border-white/80 bg-arcade-coral text-[10px] font-bold text-slate-950 shadow-glowCoral sm:text-xs">
                          ◆
                        </span>
                      )}
                      {cell === 0 && isHint && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-arcade-neon/25 font-mono text-[10px] font-bold text-arcade-neon">
                          {flipCount}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {aiStats && mode === 'ai' && (
        <p className="text-center font-mono text-[11px] text-slate-400">
          {aiStats.engine === 'rust-wasm' ? 'Rust/WASM' : t.arcade.othello.tsFallbackShort} · {aiStats.nodes} {t.arcade.othello.nodesLabel} · {aiStats.timeMs} ms
        </p>
      )}
    </div>
  );
}
