import { Cpu, Globe, RotateCcw, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import {
  C4_COLS,
  createConnectFourBoard,
  dropConnectFourPiece,
  findConnectFourWinner,
  isConnectFourDraw,
} from '../../utils/advancedGames';
import { soundManager } from '../../utils/soundManager';
import {
  computeConnectFourAiMove,
  loadWasmEngine,
  type AiMoveResult,
  type CellValue,
  type ConnectFourBoard,
} from '../../utils/wasmEngine';

interface ConnectFourGameProps {
  onPlayOnline?: () => void;
}

export function ConnectFourGame({ onPlayOnline }: ConnectFourGameProps) {
  const { t } = useI18n();
  const [board, setBoard] = useState<ConnectFourBoard>(() => createConnectFourBoard());
  const [turn, setTurn] = useState<CellValue>(1);
  const [mode, setMode] = useState<'ai' | 'pvp'>('ai');
  const [depth, setDepth] = useState<2 | 4 | 6>(4);
  const [winner, setWinner] = useState<CellValue>(0);
  const [winLine, setWinLine] = useState<Array<[number, number]>>([]);
  const [isDraw, setIsDraw] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [aiStats, setAiStats] = useState<AiMoveResult | null>(null);
  const [wasmActive, setWasmActive] = useState(false);

  // Generation counter + timeout ref prevent stale AI moves after Reset / mode switch / unmount
  const gameGenRef = useRef(0);
  const aiTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void loadWasmEngine().then((w) => setWasmActive(Boolean(w)));
    return () => {
      gameGenRef.current += 1;
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, []);

  const reset = useCallback(() => {
    gameGenRef.current += 1;
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    setBoard(createConnectFourBoard());
    setTurn(1);
    setWinner(0);
    setWinLine([]);
    setIsDraw(false);
    setThinking(false);
    setAiStats(null);
    soundManager.click();
  }, []);

  const applyMove = useCallback((currentBoard: ConnectFourBoard, col: number, player: CellValue) => {
    const dropped = dropConnectFourPiece(currentBoard, col, player);
    if (!dropped) return null;

    setBoard(dropped.board);
    const win = findConnectFourWinner(dropped.board);
    if (win) {
      setWinner(win.winner);
      setWinLine(win.line);
      soundManager.fanfare();
      return { board: dropped.board, ended: true };
    }
    if (isConnectFourDraw(dropped.board)) {
      setIsDraw(true);
      soundManager.wrong();
      return { board: dropped.board, ended: true };
    }
    soundManager.pop();
    setTurn(player === 1 ? 2 : 1);
    return { board: dropped.board, ended: false };
  }, []);

  const handleColumnClick = async (col: number) => {
    if (winner || isDraw || thinking) return;
    if (mode === 'ai' && turn !== 1) return;

    const afterHuman = applyMove(board, col, turn);
    if (!afterHuman || afterHuman.ended || mode !== 'ai') return;

    const activeGen = gameGenRef.current;
    setThinking(true);
    aiTimerRef.current = window.setTimeout(async () => {
      aiTimerRef.current = null;
      const ai = await computeConnectFourAiMove(afterHuman.board, depth, 2);
      if (gameGenRef.current !== activeGen) return;
      setAiStats(ai);
      const applied = ai.col >= 0 ? applyMove(afterHuman.board, ai.col, 2) : null;
      if (!applied) {
        // Recover cleanly if AI returned an invalid column so turn never soft-locks
        const fallbackCol = Array.from({ length: C4_COLS }, (_, i) => i).find(
          (colIdx) => afterHuman.board[0][colIdx] === 0
        );
        if (fallbackCol !== undefined) {
          applyMove(afterHuman.board, fallbackCol, 2);
        } else {
          setIsDraw(true);
        }
      }
      setThinking(false);
    }, 60);
  };

  const isWinCell = (r: number, c: number) => winLine.some(([wr, wc]) => wr === r && wc === c);

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl font-bold text-white">{t.arcade.c4.title}</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
              <Cpu className="h-3 w-3" />
              {wasmActive ? 'RUST + WASM' : t.arcade.c4.tsFallbackBadge}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">{t.arcade.c4.hint}</p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-arcade-border bg-arcade-card p-1">
          <button
            onClick={() => {
              setMode('ai');
              reset();
            }}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
              mode === 'ai' ? 'bg-arcade-blue text-slate-950' : 'text-slate-300'
            }`}
          >
            {t.arcade.c4.vsAi}
          </button>
          <button
            onClick={() => {
              setMode('pvp');
              reset();
            }}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
              mode === 'pvp' ? 'bg-arcade-coral text-slate-950' : 'text-slate-300'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t.arcade.c4.pvp}
          </button>
        </div>
      </div>

      {mode === 'ai' && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { d: 2 as const, label: t.party.difficulties.easy },
                { d: 4 as const, label: t.party.difficulties.medium },
                { d: 6 as const, label: t.party.difficulties.hard },
              ]
            ).map(({ d, label }) => (
              <button
                key={d}
                onClick={() => {
                  setDepth(d);
                  reset();
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  depth === d
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-arcade-border bg-arcade-card text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {aiStats && (
            <span className="font-mono text-[11px] text-slate-400">
              {aiStats.nodes.toLocaleString()} {t.arcade.c4.nodesLabel} · {aiStats.timeMs} ms
            </span>
          )}
        </div>
      )}

      {/* Status banner */}
      <div className="mb-3 text-center text-sm font-bold" aria-live="polite">
        {winner ? (
          <span className={winner === 1 ? 'text-arcade-blue' : 'text-arcade-coral'}>
            {winner === 1
              ? t.arcade.c4.p1Wins
              : mode === 'ai'
                ? t.arcade.c4.aiWins
                : t.arcade.c4.p2Wins}
          </span>
        ) : isDraw ? (
          <span className="text-arcade-gold">{t.arcade.c4.draw}</span>
        ) : thinking ? (
          <span className="text-amber-300">{t.arcade.c4.thinking}</span>
        ) : (
          <span className={turn === 1 ? 'text-arcade-blue' : 'text-arcade-coral'}>
            {turn === 1 ? t.arcade.c4.p1Turn : mode === 'ai' ? t.arcade.c4.aiTurn : t.arcade.c4.p2Turn}
          </span>
        )}
      </div>

      {/* Board */}
      <div className="glass-panel p-2.5 sm:p-3.5" role="application" aria-label={t.arcade.c4.boardAria}>
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {board.map((row, r) =>
            row.map((cell, c) => (
              <button
                key={`${r}-${c}`}
                type="button"
                disabled={Boolean(winner || isDraw || thinking)}
                onClick={() => void handleColumnClick(c)}
                aria-label={`${t.arcade.c4.columnAria} ${c + 1}, R${r + 1}${
                  cell === 1 ? ' (●)' : cell === 2 ? ' (◆)' : ''
                }`}
                className={`flex aspect-square items-center justify-center rounded-full border-2 transition-transform touch-manipulation ${
                  cell === 0
                    ? 'border-arcade-border bg-arcade-bg/85 hover:border-arcade-blue/60'
                    : cell === 1
                      ? 'border-sky-200 bg-arcade-blue text-slate-950 shadow-glowBlue'
                      : 'border-rose-200 bg-arcade-coral text-slate-950 shadow-glowCoral'
                } ${isWinCell(r, c) ? 'ring-4 ring-arcade-neon scale-105' : ''}`}
              >
                {cell === 1 ? (
                  <span className="text-xs font-bold sm:text-sm" aria-hidden="true">
                    ●
                  </span>
                ) : cell === 2 ? (
                  <span className="text-xs font-bold sm:text-sm" aria-hidden="true">
                    ◆
                  </span>
                ) : null}
              </button>
            ))
          )}
        </div>
        <div className="mt-2 grid grid-cols-7 text-center font-mono text-[10px] text-slate-500">
          {Array.from({ length: C4_COLS }).map((_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap justify-center gap-2.5">
        <button onClick={reset} className="btn-ghost text-sm">
          <RotateCcw className="h-4 w-4" />
          {t.arcade.newGame}
        </button>
        {onPlayOnline && (
          <button onClick={onPlayOnline} className="btn-primary text-sm">
            <Globe className="h-4 w-4" />
            {t.arcade.c4.playOnline}
          </button>
        )}
      </div>
    </div>
  );
}
