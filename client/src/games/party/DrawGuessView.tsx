import { Clock, Eraser, FastForward, PaintBucket, Pencil, Send, Trash2, Undo2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useHostCountdownTick } from '../../hooks/useHostCountdownTick';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useI18n } from '../../i18n/LanguageContext';
import type { DrawPreviewSegment, DrawStroke, PublicDrawState, PublicRoomState } from '../../types';
import { unlockAchievement } from '../../utils/achievements';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

const COLORS = ['#ffffff', '#38bdf8', '#ff6b6b', '#a3e635', '#facc15', '#a855f7', '#fb923c'];
const BRUSH_SIZES = [
  { label: 'S', value: 4 },
  { label: 'M', value: 8 },
  { label: 'L', value: 14 },
  { label: 'XL', value: 22 },
];
const BG_COLOR = '#0f172a';

interface DrawGuessViewProps {
  room: PublicRoomState;
  game: PublicDrawState;
  playerId: string;
  isTvHost: boolean;
  serverTimeOffsetMs: number;
  onSendStroke: (stroke: DrawStroke, onAck?: (res: { ok: boolean; error?: string }) => void) => void;
  onSendPreview: (seg: DrawPreviewSegment) => void;
  onUndoStroke: () => void;
  onClearCanvas: () => void;
  onSubmitGuess: (text: string) => Promise<{ ok: boolean; isCorrect?: boolean; error?: string }>;
  onSkipRound: () => void;
  subscribeStroke: (fn: (stroke: DrawStroke) => void) => () => void;
  subscribePreview: (fn: (seg: DrawPreviewSegment) => void) => () => void;
  subscribeUndo: (fn: (strokeId: string) => void) => () => void;
  subscribeClear: (fn: () => void) => () => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

function floodFill(ctx: CanvasRenderingContext2D, nx: number, ny: number, hexColor: string) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const startX = Math.max(0, Math.min(w - 1, Math.floor(nx * w)));
  const startY = Math.max(0, Math.min(h - 1, Math.floor(ny * h)));
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const targetIdx = (startY * w + startX) * 4;
  const tr = data[targetIdx];
  const tg = data[targetIdx + 1];
  const tb = data[targetIdx + 2];
  const [fr, fg, fb, fa] = hexToRgba(hexColor);

  const tol = 28;
  if (Math.abs(tr - fr) <= tol && Math.abs(tg - fg) <= tol && Math.abs(tb - fb) <= tol) {
    return;
  }

  const stack: number[] = [startX, startY];
  const visited = new Uint8Array(w * h);
  visited[startY * w + startX] = 1;
  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const p = y * w + x;
    const idx = p * 4;
    if (
      Math.abs(data[idx] - tr) > tol ||
      Math.abs(data[idx + 1] - tg) > tol ||
      Math.abs(data[idx + 2] - tb) > tol
    ) {
      continue;
    }
    data[idx] = fr;
    data[idx + 1] = fg;
    data[idx + 2] = fb;
    data[idx + 3] = fa;
    if (x + 1 < w && !visited[p + 1]) {
      visited[p + 1] = 1;
      stack.push(x + 1, y);
    }
    if (x - 1 >= 0 && !visited[p - 1]) {
      visited[p - 1] = 1;
      stack.push(x - 1, y);
    }
    if (y + 1 < h && !visited[p + w]) {
      visited[p + w] = 1;
      stack.push(x, y + 1);
    }
    if (y - 1 >= 0 && !visited[p - w]) {
      visited[p - w] = 1;
      stack.push(x, y - 1);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawStrokeOnCtx(ctx: CanvasRenderingContext2D, stroke: DrawStroke, w: number, h: number) {
  if (stroke.points.length === 0) return;
  if (stroke.tool === 'fill') {
    floodFill(ctx, stroke.points[0].x, stroke.points[0].y, stroke.color);
    return;
  }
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
  serverTimeOffsetMs,
  onSendStroke,
  onSendPreview,
  onUndoStroke,
  onClearCanvas,
  onSubmitGuess,
  onSkipRound,
  subscribeStroke,
  subscribePreview,
  subscribeUndo,
  subscribeClear,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: DrawGuessViewProps) {
  const { t } = useI18n();
  const timeLeft = useCountdown(game.endsAt, serverTimeOffsetMs);
  const reducedMotion = useReducedMotion();
  const totalSeconds = Math.max(1, Math.round((game.roundDurationMs ?? 60_000) / 1000));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const guessFeedRef = useRef<HTMLDivElement | null>(null);
  const localStrokesRef = useRef<DrawStroke[]>([]);
  const pendingStrokeIdsRef = useRef<Set<string>>(new Set());
  const lastRoundRef = useRef<number>(-1);
  const drawingRef = useRef(false);
  const activePointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const lastPreviewPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastPreviewAtRef = useRef(0);
  const [color, setColor] = useState(COLORS[1]);
  const [size, setSize] = useState(8);
  const [tool, setTool] = useState<'pen' | 'eraser' | 'fill'>('pen');
  const activeToolRef = useRef<{ color: string; size: number; tool: 'pen' | 'eraser' | 'fill' }>({
    color: COLORS[1],
    size: 8,
    tool: 'pen',
  });
  activeToolRef.current = { color, size, tool };
  const [guessText, setGuessText] = useState('');
  const [guessError, setGuessError] = useState<string | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);

  const isHost = room.hostPlayerId === playerId;
  useHostCountdownTick(isHost, game.stage === 'drawing', timeLeft, `draw:${game.round}`);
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
    if (drawingRef.current && activePointsRef.current.length > 0 && activeToolRef.current.tool !== 'fill') {
      drawStrokeOnCtx(
        ctx,
        {
          id: 'active',
          points: activePointsRef.current,
          color: activeToolRef.current.color,
          size: activeToolRef.current.size,
          tool: activeToolRef.current.tool,
        },
        canvas.width,
        canvas.height
      );
    }
  }, []);

  useEffect(() => {
    const roundChanged = lastRoundRef.current !== game.round;
    if (roundChanged) {
      lastRoundRef.current = game.round;
      drawingRef.current = false;
      activePointsRef.current = [];
      lastPreviewPointRef.current = null;
      pendingStrokeIdsRef.current.clear();
      setGuessText('');
      setGuessError(null);
      localStrokesRef.current = [...game.strokes];
      setStrokeCount(game.strokes.length);
      repaintAll(localStrokesRef.current);
      return;
    }

    // Preserve in-flight local strokes not yet echoed in room:state so the drawer never sees strokes vanish
    const local = localStrokesRef.current;
    const serverIds = new Set(game.strokes.map((s) => s.id));
    for (const pid of pendingStrokeIdsRef.current) {
      if (serverIds.has(pid)) pendingStrokeIdsRef.current.delete(pid);
    }
    const pendingLocal = local.filter((s) => pendingStrokeIdsRef.current.has(s.id) && !serverIds.has(s.id));
    const serverLen = game.strokes.length;
    const sameTail =
      pendingLocal.length === 0 &&
      serverLen === local.length &&
      (serverLen === 0 || game.strokes[serverLen - 1]?.id === local[local.length - 1]?.id);
    if (!sameTail && !drawingRef.current) {
      const merged = [...game.strokes, ...pendingLocal];
      localStrokesRef.current = merged;
      setStrokeCount(merged.length);
      repaintAll(merged);
    }
  }, [game.round, game.strokes, repaintAll]);

  useEffect(() => {
    const el = guessFeedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [game.guesses.length]);

  useEffect(() => {
    if (game.stage === 'podium' && !isSpectator && !isTvHost) {
      unlockAchievement('artist');
    }
  }, [game.stage, isSpectator, isTvHost]);

  useEffect(() => {
    const unsubStroke = subscribeStroke((stroke) => {
      if (localStrokesRef.current.some((s) => s.id === stroke.id)) return;
      localStrokesRef.current.push(stroke);
      setStrokeCount(localStrokesRef.current.length);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        drawStrokeOnCtx(ctx, stroke, canvas.width, canvas.height);
      }
    });
    const unsubPreview = subscribePreview((seg) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        drawStrokeOnCtx(
          ctx,
          { id: 'preview', points: [seg.from, seg.to], color: seg.color, size: seg.size, tool: seg.tool },
          canvas.width,
          canvas.height
        );
      }
    });
    const unsubUndo = subscribeUndo((strokeId) => {
      const idx = localStrokesRef.current.findIndex((s) => s.id === strokeId);
      if (idx >= 0) {
        localStrokesRef.current.splice(idx, 1);
      } else {
        localStrokesRef.current.pop();
      }
      setStrokeCount(localStrokesRef.current.length);
      repaintAll(localStrokesRef.current);
    });
    const unsubClear = subscribeClear(() => {
      localStrokesRef.current = [];
      setStrokeCount(0);
      repaintAll([]);
    });
    return () => {
      unsubStroke();
      unsubPreview();
      unsubUndo();
      unsubClear();
    };
  }, [repaintAll, subscribeClear, subscribePreview, subscribeStroke, subscribeUndo]);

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
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = getNormalizedPoint(e);

    if (tool === 'fill') {
      const stroke: DrawStroke = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        points: [pt],
        color,
        size,
        tool: 'fill',
      };
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        drawStrokeOnCtx(ctx, stroke, canvas.width, canvas.height);
      }
      pendingStrokeIdsRef.current.add(stroke.id);
      localStrokesRef.current.push(stroke);
      setStrokeCount(localStrokesRef.current.length);
      onSendStroke(stroke, (res) => {
        pendingStrokeIdsRef.current.delete(stroke.id);
        if (!res?.ok) {
          localStrokesRef.current = localStrokesRef.current.filter((s) => s.id !== stroke.id);
          setStrokeCount(localStrokesRef.current.length);
          repaintAll(localStrokesRef.current);
        }
      });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    activePointsRef.current = [pt];
    lastPreviewPointRef.current = pt;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      drawStrokeOnCtx(
        ctx,
        { id: 'tmp-dot', points: [pt], color, size, tool },
        canvas.width,
        canvas.height
      );
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !game.isDrawer || game.stage !== 'drawing' || tool === 'fill') return;
    const pt = getNormalizedPoint(e);
    const prev = activePointsRef.current[activePointsRef.current.length - 1];
    activePointsRef.current.push(pt);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx && prev) {
      drawStrokeOnCtx(
        ctx,
        { id: 'tmp', points: [prev, pt], color, size, tool },
        canvas.width,
        canvas.height
      );
      const now = performance.now();
      if (now - lastPreviewAtRef.current >= 28) {
        lastPreviewAtRef.current = now;
        const previewFrom = lastPreviewPointRef.current ?? prev;
        lastPreviewPointRef.current = pt;
        onSendPreview({ from: previewFrom, to: pt, color, size, tool });
      }
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const pts = activePointsRef.current;
    activePointsRef.current = [];
    lastPreviewPointRef.current = null;
    if (pts.length === 0 || tool === 'fill') return;

    for (let i = 0; i < pts.length; i += 180) {
      const chunk = pts.slice(i, i + 181);
      const stroke: DrawStroke = {
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        points: chunk,
        color,
        size,
        tool,
      };
      pendingStrokeIdsRef.current.add(stroke.id);
      localStrokesRef.current.push(stroke);
      onSendStroke(stroke, (res) => {
        pendingStrokeIdsRef.current.delete(stroke.id);
        if (!res?.ok) {
          localStrokesRef.current = localStrokesRef.current.filter((s) => s.id !== stroke.id);
          setStrokeCount(localStrokesRef.current.length);
          repaintAll(localStrokesRef.current);
        }
      });
    }
    setStrokeCount(localStrokesRef.current.length);
  };

  const handleGuessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = guessText.trim();
    if (!text) return;
    setGuessError(null);
    const res = await onSubmitGuess(text);
    if (!res?.ok) {
      soundManager.wrong();
      const code = res?.error ?? 'GENERIC';
      setGuessError(t.party.errors[code as keyof typeof t.party.errors] ?? t.party.errors.GENERIC);
      return;
    }
    setGuessText('');
    if (res.isCorrect) soundManager.correct();
    else soundManager.click();
  };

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

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-arcade-border bg-arcade-card px-3 py-1 font-mono text-xs font-bold text-arcade-blue">
            {game.round} / {game.totalRounds}
          </span>
          <span className="text-sm font-semibold text-white" aria-live="polite">
            {game.stage === 'roundEnd' ? (
              <>
                {timeLeft > 0 ? t.party.draw.roundOverWordWas : t.party.draw.roundEndTitle}{' '}
                <span className="font-display text-lg text-arcade-neon">{game.secretWord}</span>
              </>
            ) : game.isDrawer ? (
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

        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-sm font-bold ${
              game.stage === 'drawing' && timeLeft > 0 && timeLeft <= 5
                ? `border-arcade-coral bg-arcade-coral/20 text-arcade-coral ${reducedMotion ? '' : 'tension-pulse'}`
                : 'border-arcade-blue/50 bg-arcade-blue/10 text-arcade-blue'
            }`}
          >
            <Clock className="h-4 w-4" />
            {timeLeft}
            {t.app.seconds}
          </span>
          {isHost && (
            <button onClick={onSkipRound} className="btn-ghost p-2 text-xs" title={t.party.skipRound}>
              <FastForward className="h-4 w-4 text-arcade-blue" />
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-arcade-card">
        <div
          className={`h-full transition-all duration-300 ${timeLeft <= 10 ? 'bg-arcade-coral' : 'bg-arcade-blue'}`}
          style={{
            width: `${game.stage === 'drawing' ? Math.min(100, (timeLeft / totalSeconds) * 100) : 100}%`,
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Canvas */}
        <div className="lg:col-span-2 space-y-3">
          <div className="relative overflow-hidden rounded-2xl border-2 border-arcade-border bg-slate-900">
            <canvas
              ref={canvasRef}
              width={640}
              height={400}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`block w-full aspect-[8/5] touch-none ${
                game.isDrawer && game.stage === 'drawing' ? 'cursor-crosshair' : 'cursor-default'
              }`}
              aria-label={t.party.draw.canvasAria}
            />
            {game.stage === 'roundEnd' && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 p-4 text-center backdrop-blur-sm animate-popIn"
                aria-live="polite"
              >
                <p className="text-sm font-semibold text-slate-300">
                  {timeLeft > 0 ? t.party.draw.roundOverWordWas : t.party.draw.roundEndTitle}
                </p>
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
                    aria-pressed={tool !== 'eraser' && color === c}
                    onClick={() => {
                      setColor(c);
                      if (tool === 'eraser') setTool('pen');
                    }}
                    className={`h-7 w-7 rounded-full border-2 transition-transform ${
                      tool !== 'eraser' && color === c ? 'border-white scale-110' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`${t.party.draw.colorAria} ${c}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 rounded-lg bg-arcade-card p-0.5">
                  {BRUSH_SIZES.map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      aria-pressed={size === b.value}
                      onClick={() => setSize(b.value)}
                      className={`h-7 w-7 rounded-md text-[11px] font-bold transition-colors ${
                        size === b.value ? 'bg-arcade-blue text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-pressed={tool === 'pen'}
                  onClick={() => setTool('pen')}
                  className={`btn-ghost p-2 ${tool === 'pen' ? 'border-arcade-blue text-arcade-blue' : ''}`}
                  aria-label={t.party.draw.pen}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-pressed={tool === 'fill'}
                  onClick={() => setTool('fill')}
                  className={`btn-ghost p-2 ${tool === 'fill' ? 'border-arcade-gold text-arcade-gold' : ''}`}
                  aria-label={t.party.draw.fill}
                >
                  <PaintBucket className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-pressed={tool === 'eraser'}
                  onClick={() => setTool('eraser')}
                  className={`btn-ghost p-2 ${tool === 'eraser' ? 'border-arcade-coral text-arcade-coral' : ''}`}
                  aria-label={t.party.draw.eraser}
                >
                  <Eraser className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onUndoStroke}
                  disabled={strokeCount === 0}
                  className="btn-ghost p-2"
                  aria-label={t.app.undo}
                  title={t.app.undo}
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStrokesRef.current = [];
                    setStrokeCount(0);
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
            <div ref={guessFeedRef} className="flex-1 space-y-1.5 overflow-y-auto pr-1" aria-live="polite">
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
              <div className="mt-2 space-y-1">
                <form onSubmit={handleGuessSubmit} className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={60}
                    disabled={alreadyGuessed}
                    value={guessText}
                    onChange={(e) => {
                      setGuessText(e.target.value);
                      if (guessError) setGuessError(null);
                    }}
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
                {guessError && (
                  <p role="alert" className="text-xs font-semibold text-arcade-coral">
                    {guessError}
                  </p>
                )}
              </div>
            )}
          </div>
          <Leaderboard players={room.players} />
        </div>
      </div>
    </div>
  );
}
