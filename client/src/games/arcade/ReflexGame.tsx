import { Play, RotateCcw, Target, Trophy, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import { unlockAchievement } from '../../utils/achievements';
import { calculateReflexHitScore, getReflexSpawnInterval } from '../../utils/arcadeLogic';
import { soundManager } from '../../utils/soundManager';
import { readJson, writeJson } from '../../utils/storage';

const BEST_KEY = 'partyarcade:reflex:best';
const GAME_DURATION = 30;

interface ActiveTarget {
  id: number;
  x: number; // %
  y: number; // %
  size: number; // px
  color: string;
}

const TARGET_COLORS = [
  'from-arcade-blue to-cyan-300 shadow-glowBlue',
  'from-arcade-coral to-amber-300 shadow-glowCoral',
  'from-arcade-neon to-emerald-300 shadow-glowLime',
];

export function ReflexGame() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'idle' | 'playing' | 'done'>('idle');
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => readJson(BEST_KEY, 0));
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [target, setTarget] = useState<ActiveTarget | null>(null);
  const targetIdRef = useRef(0);
  const spawnTimeoutRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const phaseRef = useRef<'idle' | 'playing' | 'done'>('idle');
  const comboRef = useRef(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    comboRef.current = combo;
  }, [combo]);

  const clearSpawnTimer = () => {
    if (spawnTimeoutRef.current !== null) {
      window.clearTimeout(spawnTimeoutRef.current);
      spawnTimeoutRef.current = null;
    }
  };

  const spawnTarget = useCallback((isMissFromTimeout = false) => {
    if (phaseRef.current !== 'playing') return;
    if (isMissFromTimeout) {
      setMisses((m) => m + 1);
      comboRef.current = 0;
      setCombo(0);
    }

    targetIdRef.current += 1;
    const elapsed = (Date.now() - startTimeRef.current) / 1000;
    const size = Math.max(46, 68 - Math.floor(elapsed * 0.7));
    const color = TARGET_COLORS[targetIdRef.current % TARGET_COLORS.length];

    setTarget({
      id: targetIdRef.current,
      x: 12 + Math.random() * 76,
      y: 15 + Math.random() * 70,
      size,
      color,
    });

    const interval = getReflexSpawnInterval(elapsed);
    spawnTimeoutRef.current = window.setTimeout(() => {
      spawnTarget(true);
    }, interval * 1.45);
  }, []);

  const startGame = () => {
    clearSpawnTimer();
    soundManager.click();
    setPhase('playing');
    phaseRef.current = 'playing';
    setTimeLeft(GAME_DURATION);
    setScore(0);
    comboRef.current = 0;
    setCombo(0);
    setMaxCombo(0);
    setHits(0);
    setMisses(0);
    setTarget(null);
    startTimeRef.current = Date.now();
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    spawnTarget(false);
    const id = window.setInterval(() => {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      const remain = Math.max(0, GAME_DURATION - elapsed);
      setTimeLeft(remain);
      if (remain <= 0) {
        window.clearInterval(id);
        clearSpawnTimer();
        setPhase('done');
        phaseRef.current = 'done';
        setTarget(null);
        soundManager.fanfare();
      }
    }, 100);
    return () => {
      window.clearInterval(id);
      clearSpawnTimer();
    };
  }, [phase, spawnTarget]);

  useEffect(() => {
    if (phase === 'done') {
      if (score > best) {
        setBest(score);
        writeJson(BEST_KEY, score);
      }
      if (score >= 1200) unlockAchievement('quick_thinker');
    }
  }, [best, phase, score]);

  const handleHit = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (phaseRef.current !== 'playing') return;
    clearSpawnTimer();

    const nextCombo = comboRef.current + 1;
    comboRef.current = nextCombo;
    const pts = calculateReflexHitScore(nextCombo);
    setCombo(nextCombo);
    setMaxCombo((m) => Math.max(m, nextCombo));
    setHits((h) => h + 1);
    setScore((s) => s + pts);
    soundManager.combo(nextCombo);

    if (nextCombo >= 10) {
      unlockAchievement('reflex_pro');
    }
    spawnTarget(false);
  };

  const handleArenaMiss = () => {
    if (phaseRef.current !== 'playing') return;
    setMisses((m) => m + 1);
    comboRef.current = 0;
    setCombo(0);
    soundManager.wrong();
  };

  const accuracy = hits + misses > 0 ? Math.round((hits / (hits + misses)) * 100) : 100;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.reflex.title}</h1>
          <p className="text-sm text-slate-400">{t.arcade.reflex.hint}</p>
        </div>
        <div className="glass-panel flex items-center gap-2 px-3 py-1.5">
          <Trophy className="h-4 w-4 text-arcade-gold" />
          <span className="text-xs font-semibold text-slate-400">{t.app.best}</span>
          <span className="font-mono font-bold text-arcade-gold">{best}</span>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-4 gap-2">
        <div className="glass-panel p-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.arcade.reflex.timeLeft}</p>
          <p className={`font-mono text-xl font-bold ${timeLeft < 6 ? 'text-arcade-coral' : 'text-white'}`}>
            {Math.ceil(timeLeft)}
            {t.app.seconds}
          </p>
        </div>
        <div className="glass-panel p-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.app.score}</p>
          <p className="font-mono text-xl font-bold text-arcade-blue">{score}</p>
        </div>
        <div className="glass-panel p-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.arcade.reflex.combo}</p>
          <p className="font-mono text-xl font-bold text-arcade-neon">{combo}x</p>
        </div>
        <div className="glass-panel p-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.arcade.reflex.accuracy}</p>
          <p className="font-mono text-xl font-bold text-arcade-gold">{accuracy}%</p>
        </div>
      </div>

      <div
        onClick={handleArenaMiss}
        className="relative h-[320px] w-full overflow-hidden rounded-2xl border-2 border-arcade-border bg-arcade-surface/90 shadow-inner sm:h-[420px] lg:h-[460px] cursor-crosshair select-none touch-manipulation"
      >
        {/* Subtle grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(rgba(56,189,248,0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.2) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />

        {phase === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-arcade-blue/15 text-arcade-blue shadow-glowBlue">
              <Zap className="h-8 w-8" />
            </div>
            <button onClick={startGame} className="btn-primary px-8 py-4 text-lg">
              <Play className="h-5 w-5" />
              {t.arcade.reflex.startBtn}
            </button>
          </div>
        )}

        {phase === 'playing' && target && (
          <button
            key={target.id}
            onClick={handleHit}
            aria-label={t.arcade.reflex.targetAria}
            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-br ${target.color} flex items-center justify-center border-2 border-white transition-transform hover:scale-105 active:scale-90 animate-popIn`}
            style={{
              left: `${target.x}%`,
              top: `${target.y}%`,
              width: `${target.size}px`,
              height: `${target.size}px`,
            }}
          >
            <Target className="h-1/2 w-1/2 text-slate-950" />
          </button>
        )}

        {phase === 'done' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center backdrop-blur-sm animate-popIn">
            <p className="font-display text-3xl font-bold text-white">{t.arcade.reflex.resultTitle}</p>
            <p className="mt-2 font-mono text-4xl font-bold text-arcade-blue">{score}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm text-slate-300">
              <span>
                {t.arcade.reflex.hits}: <strong className="text-arcade-neon">{hits}</strong>
              </span>
              <span>
                {t.arcade.reflex.misses}: <strong className="text-arcade-coral">{misses}</strong>
              </span>
              <span>
                Max {t.arcade.reflex.combo}: <strong className="text-arcade-gold">{maxCombo}x</strong>
              </span>
            </div>
            <button onClick={startGame} className="btn-lime mt-6 px-7 py-3">
              <RotateCcw className="h-4 w-4" />
              {t.app.playAgain}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
