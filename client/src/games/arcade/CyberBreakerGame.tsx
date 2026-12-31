import { Calendar, Ghost, Link2, Pause, Play, RotateCcw, Sparkles, Trophy, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShareButton } from '../../components/ShareButton';
import { useI18n } from '../../i18n/LanguageContext';
import {
  createInitialBreakerState,
  launchStuckBalls,
  PADDLE_H,
  PADDLE_Y,
  POWERUP_META,
  startNextLevel,
  stepBreaker,
  WORLD_H,
  WORLD_W,
  type BreakerEvent,
  type BreakerState,
} from '../../utils/breakerEngine';
import {
  buildChallengeUrl,
  getDailyGhost,
  readChallengeFromLocation,
  saveDailyGhostIfBest,
  type GhostRun,
} from '../../utils/challengeReplay';
import { createSeededRng, getTodayKey, hashSeed } from '../../utils/dailySeed';
import { copyText } from '../../utils/clipboard';
import { soundManager } from '../../utils/soundManager';
import { readJson, writeJson } from '../../utils/storage';

const BEST_KEY = 'partyarcade:breaker:best';

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  speed: number;
}

function makeStars(): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < 65; i++) {
    stars.push({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      r: 0.7 + Math.random() * 1.6,
      alpha: 0.25 + Math.random() * 0.65,
      speed: 8 + Math.random() * 22,
    });
  }
  return stars;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function CyberBreakerGame() {
  const { t } = useI18n();
  const initialChallenge = useRef(readChallengeFromLocation('breaker'));
  const [dailyMode, setDailyMode] = useState(() => Boolean(initialChallenge.current));
  const [seedKey, setSeedKey] = useState<string>(() => initialChallenge.current?.seed ?? getTodayKey());
  const [ghostTarget, setGhostTarget] = useState<number | null>(() => initialChallenge.current?.targetScore ?? null);
  const [dailyGhost, setDailyGhost] = useState<GhostRun | null>(() =>
    getDailyGhost('breaker', initialChallenge.current?.seed ?? getTodayKey())
  );
  const [challengeCopied, setChallengeCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const dailyModeRef = useRef(dailyMode);
  const seedKeyRef = useRef(seedKey);
  const runRngRef = useRef<(() => number) | null>(
    initialChallenge.current
      ? createSeededRng(hashSeed(`breaker:sim:${initialChallenge.current.seed}`))
      : null
  );
  dailyModeRef.current = dailyMode;
  seedKeyRef.current = seedKey;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<BreakerState>(
    initialChallenge.current
      ? createInitialBreakerState(1, hashSeed(`breaker:${initialChallenge.current.seed}`))
      : createInitialBreakerState(1)
  );
  const targetXRef = useRef<number>(WORLD_W / 2);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const starsRef = useRef<Star[]>(makeStars());
  const bestRef = useRef<number>(readJson(BEST_KEY, 0));

  const [hud, setHud] = useState(() => ({
    status: 'idle' as BreakerState['status'],
    score: 0,
    best: bestRef.current,
    level: 1,
    lives: 3,
    combo: 0,
    maxCombo: 0,
    wideTimer: 0,
    fireTimer: 0,
    laserTimer: 0,
    shieldTimer: 0,
    hasStuckBall: true,
  }));

  const persistDailyGhost = useCallback((s: BreakerState) => {
    if (!dailyModeRef.current || s.score <= 0) return;
    const saved = saveDailyGhostIfBest({
      game: 'breaker',
      seed: seedKeyRef.current,
      score: s.score,
      dateKey: seedKeyRef.current,
      meta: { level: s.level, maxCombo: s.maxCombo },
      savedAt: Date.now(),
    });
    if (saved.saved) setDailyGhost(saved.best);
  }, []);

  const syncHud = useCallback((s: BreakerState, persistGhost = false) => {
    if (s.score > bestRef.current) {
      bestRef.current = s.score;
      writeJson(BEST_KEY, s.score);
    }
    if (persistGhost) {
      persistDailyGhost(s);
    }
    setHud({
      status: s.status,
      score: s.score,
      best: bestRef.current,
      level: s.level,
      lives: s.lives,
      combo: s.combo,
      maxCombo: s.maxCombo,
      wideTimer: s.wideTimer,
      fireTimer: s.fireTimer,
      laserTimer: s.laserTimer,
      shieldTimer: s.shieldTimer,
      hasStuckBall: s.balls.some((b) => b.stuck),
    });
  }, [persistDailyGhost]);

  useEffect(() => {
    return () => {
      persistDailyGhost(stateRef.current);
    };
  }, [persistDailyGhost]);

  const handleEvents = useCallback((events: BreakerEvent[], combo: number) => {
    if (events.includes('gameOver')) soundManager.wrong();
    else if (events.includes('levelClear')) soundManager.fanfare();
    else if (events.includes('plasmaBoom')) soundManager.correct();
    else if (events.includes('powerUp')) soundManager.merge();
    else if (events.includes('loseLife')) soundManager.wrong();
    else if (events.includes('brickBreak')) soundManager.combo(combo);
    else if (events.includes('brickHit')) soundManager.click();
    else if (events.includes('paddleHit')) soundManager.pop();
  }, []);

  const startFresh = useCallback((forceDaily?: boolean, overrideSeedKey?: string) => {
    const isDaily = forceDaily ?? dailyModeRef.current;
    const key = overrideSeedKey ?? (isDaily ? seedKeyRef.current || getTodayKey() : getTodayKey());
    dailyModeRef.current = isDaily;
    seedKeyRef.current = key;
    setDailyMode(isDaily);
    setSeedKey(key);
    const next = createInitialBreakerState(1, isDaily ? hashSeed(`breaker:${key}`) : undefined);
    next.status = 'playing';
    stateRef.current = next;
    runRngRef.current = isDaily ? createSeededRng(hashSeed(`breaker:sim:${key}`)) : null;
    targetXRef.current = WORLD_W / 2;
    launchStuckBalls(next, 0.22, runRngRef.current ?? Math.random);
    soundManager.click();
    syncHud(next);
  }, [syncHud]);

  const handleCopyChallenge = async () => {
    const runScore = Math.max(hud.score, dailyGhost?.score ?? 0);
    if (runScore <= 0) return;
    const url = buildChallengeUrl({
      game: 'breaker',
      seed: dailyMode ? seedKey : getTodayKey(),
      score: runScore,
      dateKey: dailyMode ? seedKey : getTodayKey(),
      meta: { level: Math.max(hud.level, dailyGhost?.meta.level ?? 1), maxCombo: hud.maxCombo },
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

  const advanceLevel = useCallback(() => {
    const next = startNextLevel(stateRef.current);
    stateRef.current = next;
    targetXRef.current = WORLD_W / 2;
    launchStuckBalls(next, 0.22, runRngRef.current ?? Math.random);
    soundManager.click();
    syncHud(next);
  }, [syncHud]);

  const togglePause = useCallback(() => {
    const s = stateRef.current;
    if (s.status === 'playing') {
      s.status = 'paused';
      syncHud(s, true);
    } else if (s.status === 'paused') {
      s.status = 'playing';
      syncHud(s);
    }
  }, [syncHud]);

  const handleLaunchOrAction = useCallback(() => {
    const s = stateRef.current;
    if (s.status === 'idle' || s.status === 'gameOver') {
      startFresh();
    } else if (s.status === 'levelClear') {
      advanceLevel();
    } else if (s.status === 'playing' && s.balls.some((b) => b.stuck)) {
      launchStuckBalls(s, 0.22, runRngRef.current ?? Math.random);
      soundManager.pop();
      syncHud(s);
    } else if (s.status === 'paused') {
      togglePause();
    }
  }, [advanceLevel, startFresh, syncHud, togglePause]);

  // Keyboard controls (never hijack buttons, links, inputs, or open dialogs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const isControlFocused = tag === 'BUTTON' || tag === 'A';

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        keysRef.current.right = true;
      } else if (e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
      } else if ((e.key === ' ' || e.key === 'Enter') && !isControlFocused) {
        e.preventDefault();
        if (e.repeat) return;
        handleLaunchOrAction();
      } else if ((e.key === 'p' || e.key === 'P') && !isControlFocused) {
        if (e.repeat) return;
        togglePause();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = false;
      }
    };
    const onBlur = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleLaunchOrAction, togglePause]);

  // Main 60 FPS simulation & neon Canvas rendering loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = WORLD_W * dpr;
    canvas.height = WORLD_H * dpr;

    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;

    const render = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = stateRef.current;

      // Keyboard paddle glide
      const keySpeed = 540;
      if (keysRef.current.left) targetXRef.current -= keySpeed * dt;
      if (keysRef.current.right) targetXRef.current += keySpeed * dt;
      targetXRef.current = Math.max(0, Math.min(WORLD_W, targetXRef.current));

      const events = stepBreaker(s, dt, targetXRef.current, runRngRef.current ?? Math.random);
      if (events.length > 0) {
        handleEvents(events, s.combo);
        const persist = events.includes('gameOver') || events.includes('levelClear');
        syncHud(s, persist);
      } else if (s.status === 'playing') {
        hudTimer += dt;
        if (hudTimer >= 0.12) {
          hudTimer = 0;
          syncHud(s);
        }
      }

      // Draw frame
      ctx.save();
      ctx.scale(dpr, dpr);

      if (s.shakeTimer > 0) {
        const mag = s.shakeIntensity * (s.shakeTimer / 0.24);
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      // Deep cosmic gradient background
      const bg = ctx.createLinearGradient(0, 0, 0, WORLD_H);
      bg.addColorStop(0, '#070b18');
      bg.addColorStop(0.6, '#0b1227');
      bg.addColorStop(1, '#101936');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);

      // Subtle glowing grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx <= WORLD_W; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }
      for (let gy = 0; gy <= WORLD_H; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(WORLD_W, gy);
        ctx.stroke();
      }

      // Parallax twinkling starfield
      for (const star of starsRef.current) {
        star.y += star.speed * dt;
        if (star.y > WORLD_H + 4) {
          star.y = -4;
          star.x = Math.random() * WORLD_W;
        }
        const twinkle = 0.7 + 0.3 * Math.sin(now * 0.003 + star.x);
        ctx.fillStyle = `rgba(186, 230, 253, ${star.alpha * twinkle})`;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Bottom shield barrier
      if (s.shieldTimer > 0) {
        const pulse = 0.65 + 0.35 * Math.sin(now * 0.012);
        ctx.save();
        ctx.strokeStyle = `rgba(163, 230, 53, ${pulse})`;
        ctx.shadowColor = '#a3e635';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(8, WORLD_H - 6);
        ctx.lineTo(WORLD_W - 8, WORLD_H - 6);
        ctx.stroke();
        ctx.restore();
      }

      // Bricks with bevel glow, cracks & pulsing plasma cores
      for (const b of s.bricks) {
        ctx.save();
        const isPlasma = b.kind === 'plasma';
        const pulse = isPlasma ? 0.8 + 0.2 * Math.sin(now * 0.009 + b.id) : 1;

        ctx.shadowColor = b.color;
        ctx.shadowBlur = isPlasma ? 16 * pulse : 8;
        ctx.fillStyle = b.color;
        drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fill();

        // Top gloss bevel
        ctx.shadowBlur = 0;
        const gloss = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
        gloss.addColorStop(0, 'rgba(255,255,255,0.42)');
        gloss.addColorStop(0.5, 'rgba(255,255,255,0.06)');
        gloss.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = gloss;
        drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fill();

        // Damage crack lines
        if (b.hp < b.maxHp) {
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(b.x + b.w * 0.25, b.y + 2);
          ctx.lineTo(b.x + b.w * 0.45, b.y + b.h * 0.55);
          ctx.lineTo(b.x + b.w * 0.72, b.y + b.h - 2);
          ctx.stroke();
        }

        // Plasma core diamond marker
        if (isPlasma) {
          const cx = b.x + b.w / 2;
          const cy = b.y + b.h / 2;
          ctx.fillStyle = '#090d1a';
          ctx.beginPath();
          ctx.moveTo(cx, cy - 6);
          ctx.lineTo(cx + 6, cy);
          ctx.lineTo(cx, cy + 6);
          ctx.lineTo(cx - 6, cy);
          ctx.closePath();
          ctx.fill();
        } else if (b.kind === 'armor' && b.hp > 1) {
          ctx.fillStyle = 'rgba(15,23,42,0.75)';
          ctx.font = '700 11px JetBrains Mono, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(b.hp), b.x + b.w / 2, b.y + b.h / 2 + 0.5);
        }
        ctx.restore();
      }

      // Shockwaves (additive glow)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sw of s.shockwaves) {
        const alpha = Math.max(0, sw.life / sw.maxLife);
        ctx.strokeStyle = sw.color;
        ctx.globalAlpha = alpha * 0.85;
        ctx.lineWidth = 3.5 * alpha + 1;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Particle bursts
      for (const p of s.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Lasers
      ctx.save();
      ctx.fillStyle = '#ff6b6b';
      ctx.shadowColor = '#ff6b6b';
      ctx.shadowBlur = 12;
      for (const bolt of s.lasers) {
        drawRoundedRect(ctx, bolt.x - 2.5, bolt.y - 10, 5, 18, 3);
        ctx.fill();
      }
      ctx.restore();

      // Power-up capsules
      for (const p of s.powerUps) {
        const meta = POWERUP_META[p.kind];
        ctx.save();
        ctx.shadowColor = meta.color;
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, p.x - 16, p.y - 10, 32, 20, 10);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = meta.color;
        ctx.font = '800 12px Space Grotesk, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.label, p.x, p.y + 0.5);
        ctx.restore();
      }

      // Paddle
      const px = s.paddleX - s.paddleW / 2;
      ctx.save();
      const paddleColor = s.laserTimer > 0 ? '#ff6b6b' : s.wideTimer > 0 ? '#a3e635' : '#38bdf8';
      ctx.shadowColor = paddleColor;
      ctx.shadowBlur = 18;
      const pGrad = ctx.createLinearGradient(px, PADDLE_Y, px + s.paddleW, PADDLE_Y + PADDLE_H);
      pGrad.addColorStop(0, '#ffffff');
      pGrad.addColorStop(0.2, paddleColor);
      pGrad.addColorStop(1, '#2563eb');
      ctx.fillStyle = pGrad;
      drawRoundedRect(ctx, px, PADDLE_Y, s.paddleW, PADDLE_H, 8);
      ctx.fill();
      if (s.laserTimer > 0) {
        ctx.fillStyle = '#ff6b6b';
        ctx.fillRect(s.paddleX - s.paddleW * 0.36 - 3, PADDLE_Y - 7, 6, 8);
        ctx.fillRect(s.paddleX + s.paddleW * 0.36 - 3, PADDLE_Y - 7, 6, 8);
      }
      ctx.restore();

      // Balls + additive neon trails
      for (const ball of s.balls) {
        const ballColor = s.fireTimer > 0 ? '#f97316' : s.combo >= 4 ? '#facc15' : '#f8fafc';
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let ti = 0; ti < ball.trail.length; ti++) {
          const pt = ball.trail[ti];
          const frac = (ti + 1) / ball.trail.length;
          ctx.fillStyle = s.fireTimer > 0 ? '#f97316' : '#38bdf8';
          ctx.globalAlpha = frac * 0.42;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, ball.radius * frac * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        ctx.save();
        ctx.shadowColor = s.fireTimer > 0 ? '#f97316' : '#38bdf8';
        ctx.shadowBlur = s.fireTimer > 0 ? 22 : 16;
        ctx.fillStyle = ballColor;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Vignette border
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, WORLD_W - 2, WORLD_H - 2);
      ctx.restore();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [handleEvents, syncHud]);

  const updatePointerTarget = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const normX = (clientX - rect.left) / rect.width;
    targetXRef.current = Math.max(0, Math.min(WORLD_W, normX * WORLD_W));
  };

  const shareText = `PartyArcade Cyber Breaker 🚀\n${t.arcade.breaker.level} ${hud.level} · ${hud.score} ${t.app.points} · ${t.arcade.breaker.maxComboLabel} ${hud.maxCombo}x`;

  return (
    <div className="mx-auto max-w-[720px] space-y-3">
      {/* Header & Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {t.arcade.breaker.title}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-arcade-coral/40 bg-arcade-coral/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-arcade-coral">
              <Zap className="h-3 w-3" />
              {t.arcade.breaker.canvasBadge}
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">{t.arcade.breaker.hint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const nextDaily = !dailyMode;
              const today = getTodayKey();
              if (nextDaily) {
                const g = getDailyGhost('breaker', today);
                setDailyGhost(g);
                setGhostTarget(g ? g.score : null);
              } else {
                setGhostTarget(null);
              }
              startFresh(nextDaily, today);
            }}
            className={`btn-ghost px-3 py-2 text-xs ${dailyMode ? 'border-arcade-neon/60 text-arcade-neon' : ''}`}
          >
            <Calendar className="h-4 w-4" />
            <span className="hidden sm:inline">{t.arcade.dailyMode}</span>
          </button>
          <button
            type="button"
            disabled={hud.status !== 'playing' && hud.status !== 'paused'}
            onClick={togglePause}
            className="btn-ghost px-3 py-2 text-xs"
            aria-label={hud.status === 'paused' ? t.arcade.breaker.resume : t.arcade.breaker.pause}
          >
            {hud.status === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => startFresh()} className="btn-ghost px-3 py-2 text-xs">
            <RotateCcw className="h-4 w-4" />
            <span className="hidden sm:inline">{t.arcade.newGame}</span>
          </button>
        </div>
      </div>

      {(ghostTarget !== null || dailyMode) && (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-arcade-purple/40 bg-arcade-purple/10 px-3.5 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-purple-200">
            <Ghost className="h-4 w-4 text-arcade-purple" />
            {ghostTarget !== null
              ? hud.score > ghostTarget
                ? `${t.arcade.ghostBeaten} (${ghostTarget})`
                : `${t.arcade.ghostTarget}: ${ghostTarget}`
              : `${t.arcade.bestToday}: ${dailyGhost?.score ?? 0}`}
          </span>
          {(hud.score > 0 || (dailyGhost?.score ?? 0) > 0) && (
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

      {/* HUD Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="glass-panel px-3.5 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.app.score}</p>
          <p className="font-mono text-lg font-bold text-white">{hud.score}</p>
        </div>
        <div className="glass-panel px-3.5 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.app.best}</p>
          <p className="flex items-center justify-center gap-1 font-mono text-lg font-bold text-arcade-gold">
            <Trophy className="h-3.5 w-3.5" />
            {hud.best}
          </p>
        </div>
        <div className="glass-panel px-3.5 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.arcade.breaker.level}</p>
          <p className="font-mono text-lg font-bold text-arcade-blue">{hud.level}</p>
        </div>
        <div className="glass-panel px-3.5 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.arcade.reflex.combo}</p>
          <p className={`font-mono text-lg font-bold ${hud.combo >= 3 ? 'text-arcade-neon' : 'text-slate-200'}`}>
            {Math.max(1, hud.combo)}x
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 glass-panel px-3.5 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.arcade.breaker.lives}</p>
          <div className="mt-1 flex items-center justify-center gap-1.5" aria-label={`${hud.lives} ${t.arcade.breaker.livesAria}`}>
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={`h-3 w-3 rounded-full transition-all ${
                  idx < hud.lives ? 'bg-arcade-coral shadow-glowCoral' : 'bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Canvas Playfield */}
      <div className="relative overflow-hidden rounded-2xl border border-arcade-blue/40 bg-slate-950 shadow-glowBlue">
        <canvas
          ref={canvasRef}
          role="application"
          aria-label={t.arcade.breaker.canvasAria}
          className="block w-full aspect-[10/7] touch-none cursor-crosshair select-none"
          onPointerMove={(e) => updatePointerTarget(e.clientX)}
          onPointerDown={(e) => {
            updatePointerTarget(e.clientX);
            if (stateRef.current.status === 'playing' && stateRef.current.balls.some((b) => b.stuck)) {
              launchStuckBalls(stateRef.current);
              soundManager.pop();
            }
          }}
        />

        {/* Overlay States */}
        {(hud.status === 'idle' ||
          hud.status === 'paused' ||
          hud.status === 'levelClear' ||
          hud.status === 'gameOver') && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
            <div className="glass-panel max-w-sm w-full p-6 text-center space-y-4 animate-popIn">
              {hud.status === 'idle' && (
                <>
                  <Sparkles className="mx-auto h-10 w-10 text-arcade-gold" />
                  <h2 className="font-display text-2xl font-bold text-white">{t.arcade.breaker.title}</h2>
                  <p className="text-xs sm:text-sm text-slate-300">{t.arcade.breaker.powerupsLegend}</p>
                  <button type="button" onClick={() => startFresh()} className="btn-lime w-full py-3 text-base">
                    <Play className="h-5 w-5" />
                    {t.arcade.breaker.startBtn}
                  </button>
                </>
              )}
              {hud.status === 'paused' && (
                <>
                  <h2 className="font-display text-2xl font-bold text-white">{t.arcade.breaker.paused}</h2>
                  <button type="button" onClick={togglePause} className="btn-primary w-full py-3">
                    <Play className="h-5 w-5" />
                    {t.arcade.breaker.resume}
                  </button>
                </>
              )}
              {hud.status === 'levelClear' && (
                <>
                  <Trophy className="mx-auto h-10 w-10 text-arcade-neon" />
                  <h2 className="font-display text-2xl font-bold text-arcade-neon">
                    {t.arcade.breaker.levelClear} {hud.level}!
                  </h2>
                  <p className="font-mono text-sm text-slate-200">+300 × {hud.level} {t.arcade.breaker.bonusLabel}</p>
                  <button type="button" onClick={advanceLevel} className="btn-lime w-full py-3">
                    <Play className="h-5 w-5" />
                    {t.arcade.breaker.nextLevel}
                  </button>
                </>
              )}
              {hud.status === 'gameOver' && (
                <>
                  <h2 className="font-display text-2xl font-bold text-arcade-coral">
                    {t.arcade.breaker.gameOver}
                  </h2>
                  <p className="font-mono text-lg font-bold text-white">
                    {hud.score} {t.app.points} · {t.arcade.breaker.level} {hud.level}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button type="button" onClick={() => startFresh()} className="btn-primary flex-1 py-3">
                      <RotateCcw className="h-4 w-4" />
                      {t.app.playAgain}
                    </button>
                    <ShareButton getText={() => shareText} />
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Active Power-Up Pills */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        {[
          { key: 'wide', label: `W · ${t.arcade.breaker.powerupWide}`, val: hud.wideTimer, color: 'text-arcade-blue border-arcade-blue/50 bg-arcade-blue/10' },
          { key: 'fire', label: `F · ${t.arcade.breaker.powerupFire}`, val: hud.fireTimer, color: 'text-orange-400 border-orange-400/50 bg-orange-400/10' },
          { key: 'laser', label: `L · ${t.arcade.breaker.powerupLaser}`, val: hud.laserTimer, color: 'text-arcade-coral border-arcade-coral/50 bg-arcade-coral/10' },
          { key: 'shield', label: `S · ${t.arcade.breaker.powerupShield}`, val: hud.shieldTimer, color: 'text-arcade-neon border-arcade-neon/50 bg-arcade-lime/10' },
        ].map((item) => (
          <span
            key={item.key}
            className={`rounded-full border px-3 py-1 font-mono font-bold transition-opacity ${
              item.val > 0 ? item.color : 'border-arcade-border bg-arcade-card/50 text-slate-500 opacity-60'
            }`}
          >
            {item.label}
            {item.val > 0 ? ` ${item.val.toFixed(0)}s` : ''}
          </span>
        ))}
      </div>
    </div>
  );
}
