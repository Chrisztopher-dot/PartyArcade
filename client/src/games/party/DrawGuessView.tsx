import { Clock, Eraser, Pencil, Send, Trash2, Undo2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useI18n } from '../../i18n/LanguageContext';
import type { DrawStroke, PublicDrawState, PublicRoomState } from '../../types';
import { unlockAchievement } from '../../utils/achievements';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

const COLORS = ['#ffffff', '#38bdf8', '#ff6b6b', '#a3e635', '#facc15', '#a855f7', '#fb923c'];
const BG_COLOR = '#0f172a';

interface DrawGuessViewProps {
  room: PublicRoomState;
  game: PublicDrawState;
  playerId: string;
  isTvHost: boolean;
  onSendStroke: (stroke: DrawStroke) => void;
  onUndoStroke: () => void;
  onClearCanvas: () => void;
  onSubmitGuess: (text: string) => Promise<{ ok: boolean; isCorrect?: boolean; error?: string }>;
  subscribeStroke: (fn: (stroke: DrawStroke) => void) => () => void;
  subscribeClear: (fn: () => void) => () => void;
  onReturnToLobby: () => void;
}

function drawStrokeOnCtx(ctx: CanvasRenderingContext2D, stroke: DrawStroke, w: number, h: number) {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = stroke.tool === 'eraser' ? BG_COLOR : stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
  if (stroke.points.length === 1) {
    ctx.lineTo(stroke.points[0].x * w + 0.1, stroke.points[0].y * h + 0.1);
  } else {
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function DrawGuessView({
  room,
  game,
  playerId,
  isTvHost,
  onSendStroke,
  onUndoStroke,
  onClearCanvas,
  onSubmitGuess,
  subscribeStroke,
  subscribeClear,
  onReturnToLobby,
}: DrawGuessViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const activePointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const [color, setColor] = useState(COLORS[1]);
  const [size, setSize] = useState(6);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [guessText, setGuessText] = useState('');

  const isHost = room.hostPlayerId === playerId;
  const me = room.players.find((p) => p.id === playerId);
  const isSpectator = Boolean(me?.isSpectator);
  const drawer = room.players.find((p) => p.id === game.currentDrawerId);
  const alreadyGuessed = game.correctGuessers.includes(playerId);

  const repaintAll = useCallback((strokes: DrawStroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      drawStrokeOnCtx(ctx, s, canvas.width, canvas.height);
    }
  }, []);

  useEffect(() => {
    repaintAll(game.strokes);
  }, [game.round, game.strokes, repaintAll]);

  useEffect(() => {
    if (game.stage === 'podium') {
      unlockAchievement('artist');
    }
  }, [game.stage]);

  useEffect(() => {
    const unsubStroke = subscribeStroke((stroke) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        drawStrokeOnCtx(ctx, stroke, canvas.width, canvas.height);
      }
    });
    const unsubClear = subscribeClear(() => {
      repaintAll([]);
    });
    return () => {
      unsubStroke();
      unsubClear();
    };
  }, [repaintAll, subscribeClear, subscribeStroke]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!game.isDrawer || game.stage !== 'drawing') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getNormalizedPoint(e);
    activePointsRef.current = [pt];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !game.isDrawer || game.stage !== 'drawing') return;
    const pt = getNormalizedPoint(e);
    activePointsRef.current.push(pt);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx && activePointsRef.current.length >= 2) {
      const lastTwo = activePointsRef.current.slice(-2);
      drawStrokeOnCtx(
        ctx,
        { id: 'tmp', points: lastTwo, color, size, tool },
        canvas.width,
        canvas.height
      );
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const pts = activePointsRef.current;
    activePointsRef.current = [];
    if (pts.length === 0) return;

    // Chunk long strokes safely under schema max (200 points)
    for (let i = 0; i < pts.length; i += 180) {
      const chunk = pts.slice(i, i + 181);
      onSendStroke({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        points: chunk,
        color,
        size,
        tool,
      });
    }
  };

  const handleGuessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guessText.trim()) return;
    const text = guessText.trim();
    setGuessText('');
    const res = await onSubmitGuess(text);
    if (res?.isCorrect) soundManager.correct();
    else soundManager.click();
  };

  if (game.stage === 'podium') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Leaderboard players={room.players} isPodium />
        {isHost && (
          <div className="flex justify-center">
            <button onClick={onReturnToLobby} className="btn-primary px-8 py-3">
              {t.app.returnToLobby}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-blue">
            {game.round} / {game.totalRounds}
          </span>
          <span className="text-sm font-semibold text-white">
            {game.isDrawer ? (
              <>
                {t.party.draw.yourTurn}{' '}
                <span className="font-display text-lg text-arcade-neon">{game.secretWord}</span>
              </>
            ) : (
              <>
                {drawer?.avatar} {drawer?.name} {t.party.draw.drawingNow} ·{' '}
                <span className="font-mono tracking-widest text-arcade-gold">{game.hint}</span>
              </>
            )}
          </span>
        </div>

        <span className="flex items-center gap-1.5 rounded-full border border-arcade-blue/50 bg-arcade-blue/10 px-3 py-1 font-mono text-sm font-bold text-arcade-blue">
          <Clock className="h-4 w-4" />
          {timeLeft}
          {t.app.seconds}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Canvas */}
        <div className="lg:col-span-2 space-y-3">
          <div className="relative overflow-hidden rounded-2xl border-2 border-arcade-border bg-slate-900">
            <canvas
              ref={canvasRef}
              width={800}
              height={500}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`block w-full aspect-[8/5] touch-none ${
                game.isDrawer && game.stage === 'drawing' ? 'cursor-crosshair' : 'cursor-default'
              }`}
              aria-label="Shared drawing canvas"
            />
            {game.stage === 'roundEnd' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 p-4 text-center backdrop-blur-sm animate-popIn">
                <p className="text-sm font-semibold text-slate-300">{t.party.draw.roundEndTitle}</p>
                <p className="mt-1 font-display text-4xl font-bold text-arcade-neon">{game.secretWord}</p>
              </div>
            )}
          </div>

          {game.isDrawer && game.stage === 'drawing' && (
            <div className="glass-panel flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setColor(c);
                      setTool('pen');
                    }}
                    className={`h-7 w-7 rounded-full border-2 transition-transform ${
                      tool === 'pen' && color === c ? 'border-white scale-110' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="range"
                  min={2}
                  max={24}
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  className="w-20 accent-arcade-blue"
                  aria-label="Brush size"
                />
                <button
                  type="button"
                  onClick={() => setTool('pen')}
                  className={`btn-ghost p-2 ${tool === 'pen' ? 'border-arcade-blue text-arcade-blue' : ''}`}
                  aria-label={t.party.draw.pen}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTool('eraser')}
                  className={`btn-ghost p-2 ${tool === 'eraser' ? 'border-arcade-coral text-arcade-coral' : ''}`}
                  aria-label={t.party.draw.eraser}
                >
                  <Eraser className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onUndoStroke}
                  disabled={game.strokes.length === 0}
                  className="btn-ghost p-2"
                  aria-label={t.app.undo}
                  title={t.app.undo}
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    repaintAll([]);
                    onClearCanvas();
                  }}
                  className="btn-ghost p-2 text-arcade-coral"
                  aria-label={t.party.draw.clear}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Guess feed */}
        <div className="flex flex-col gap-3">
          <div className="glass-panel flex h-[280px] flex-col p-3 lg:h-[360px]">
            <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
              {game.guesses.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">{t.party.draw.noGuesses}</p>
              ) : (
                game.guesses.map((g) => (
                  <div
                    key={g.id}
                    className={`rounded-lg px-2.5 py-1.5 text-xs ${
                      g.isCorrect
                        ? 'bg-arcade-lime/15 border border-arcade-neon/40 text-arcade-neon font-bold'
                        : 'bg-arcade-card text-slate-200'
                    }`}
                  >
                    <span className="font-semibold text-white">{g.playerName}</span>{' '}
                    {g.isCorrect ? t.party.draw.correctFeed : `: ${g.text}`}
                  </div>
                ))
              )}
            </div>

            {!game.isDrawer && !isSpectator && !isTvHost && game.stage === 'drawing' && (
              <form onSubmit={handleGuessSubmit} className="mt-2 flex gap-1.5">
                <input
                  type="text"
                  maxLength={60}
                  disabled={alreadyGuessed}
                  value={guessText}
                  onChange={(e) => setGuessText(e.target.value)}
                  placeholder={alreadyGuessed ? t.party.draw.guessedCorrect : t.party.draw.guessPlaceholder}
                  className="min-w-0 flex-1 rounded-xl border border-arcade-border bg-arcade-card px-3 py-2 text-sm text-white placeholder-slate-500 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={alreadyGuessed || !guessText.trim()}
                  className="btn-lime px-3 py-2"
                  aria-label={t.party.draw.guessBtn}
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
          <Leaderboard players={room.players} />
        </div>
      </div>
    </div>
  );
}
