import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Cpu,
  Gamepad2,
  QrCode,
  Sparkles,
  Tv,
  Users,
  WifiOff,
  Zap,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AchievementsModal } from './components/AchievementsModal';
import { Header } from './components/Header';
import { HostRoomModal, JoinRoomModal } from './components/RoomModals';
import { usePartySocket } from './hooks/usePartySocket';

// Code-split heavy game views for faster initial mobile load
const CyberBreakerGame = lazy(() =>
  import('./games/arcade/CyberBreakerGame').then((m) => ({ default: m.CyberBreakerGame }))
);
const Game2048 = lazy(() => import('./games/arcade/Game2048').then((m) => ({ default: m.Game2048 })));
const ReflexGame = lazy(() => import('./games/arcade/ReflexGame').then((m) => ({ default: m.ReflexGame })));
const WordleGame = lazy(() => import('./games/arcade/WordleGame').then((m) => ({ default: m.WordleGame })));
const MemoryGame = lazy(() => import('./games/arcade/MemoryGame').then((m) => ({ default: m.MemoryGame })));
const ConnectFourGame = lazy(() =>
  import('./games/arcade/ConnectFourGame').then((m) => ({ default: m.ConnectFourGame }))
);
const OthelloGame = lazy(() =>
  import('./games/arcade/OthelloGame').then((m) => ({ default: m.OthelloGame }))
);
const SnakeGame = lazy(() => import('./games/arcade/SnakeGame').then((m) => ({ default: m.SnakeGame })));
const MinesweeperGame = lazy(() =>
  import('./games/arcade/MinesweeperGame').then((m) => ({ default: m.MinesweeperGame }))
);
const PartyLobby = lazy(() => import('./games/party/PartyLobby').then((m) => ({ default: m.PartyLobby })));
import { LanguageProvider, useI18n } from './i18n/LanguageContext';
import type { AchievementId, ArcadeGameType, GameType, Language } from './types';
import {
  ALL_ACHIEVEMENTS,
  getUnlockedAchievements,
  subscribeAchievements,
} from './utils/achievements';
import { soundManager } from './utils/soundManager';

type ViewMode = 'home' | ArcadeGameType;
type ArcadeFilter = 'all' | 'action' | 'puzzle' | 'strategy';
const VALID_ARCADE_GAMES: ReadonlySet<string> = new Set([
  'breaker',
  '2048',
  'reflex',
  'wordle',
  'memory',
  'c4',
  'othello',
  'snake',
  'mines',
]);

function readInitialView(): ViewMode {
  if (typeof window === 'undefined') return 'home';
  const param = new URLSearchParams(window.location.search).get('game');
  return param && VALID_ARCADE_GAMES.has(param) ? (param as ArcadeGameType) : 'home';
}

function PartyArcadeApp() {
  const { language, t } = useI18n();
  const party = usePartySocket();
  const [view, setView] = useState<ViewMode>(readInitialView);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [hostInitialGame, setHostInitialGame] = useState<GameType>('trivia');
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinCodePrefill, setJoinCodePrefill] = useState('');
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [arcadeFilter, setArcadeFilter] = useState<ArcadeFilter>('all');
  const [unlocked, setUnlocked] = useState<AchievementId[]>(() => getUnlockedAchievements());
  const [badgeToast, setBadgeToast] = useState<AchievementId | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const navigateView = useCallback((next: ViewMode) => {
    setView(next);
    const url = new URL(window.location.href);
    url.searchParams.delete('challenge');
    if (next === 'home') {
      url.searchParams.delete('game');
    } else {
      url.searchParams.set('game', next);
      url.searchParams.delete('room');
    }
    window.history.pushState({ view: next }, '', url.pathname + url.search + url.hash);
  }, []);

  // Support browser / Android Back button navigation between Home and Arcade games
  useEffect(() => {
    const onPopState = () => {
      setView(readInitialView());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Subscribe to achievement unlocks without timer overlap
  useEffect(() => {
    const unsub = subscribeAchievements((id) => {
      setUnlocked(getUnlockedAchievements());
      setBadgeToast(id);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setBadgeToast(null);
      }, 3200);
    });
    return () => {
      unsub();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Support direct QR join links: /?room=XXXX
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam && /^[A-Za-z0-9]{4}$/.test(roomParam) && !party.roomState) {
      setJoinCodePrefill(roomParam.toUpperCase());
      setJoinModalOpen(true);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    }
  }, [party.roomState]);

  const handleCreateRoom = async (data: {
    playerName: string;
    avatar: string;
    language: Language;
    hostIsPlayer: boolean;
  }) => {
    setBusy(true);
    const res = await party.createRoom({ ...data, selectedGame: hostInitialGame });
    setBusy(false);
    if (res.ok) {
      setHostModalOpen(false);
      soundManager.correct();
    }
  };

  const handleJoinRoom = async (data: { roomCode: string; playerName: string; avatar: string }) => {
    setBusy(true);
    const res = await party.joinRoom(data);
    setBusy(false);
    if (res.ok) {
      setJoinModalOpen(false);
      soundManager.correct();
    }
  };

  const handleGoHome = () => {
    if (party.roomState) {
      party.leaveRoom();
    }
    navigateView('home');
  };

  const openHostModal = (initialGame: GameType = 'trivia') => {
    party.setError(null);
    setHostInitialGame(initialGame);
    soundManager.click();
    setHostModalOpen(true);
  };

  const inPartyRoom = Boolean(party.roomState && party.playerId);
  const showHomeBtn = inPartyRoom || view !== 'home';

  useEffect(() => {
    if (inPartyRoom) {
      setHostModalOpen(false);
      setJoinModalOpen(false);
      setJoinCodePrefill('');
    }
  }, [inPartyRoom]);

  return (
    <div className="min-h-screen neo-grid-bg flex flex-col">
      <Header
        onGoHome={handleGoHome}
        onOpenBadges={() => setBadgesOpen(true)}
        showHomeButton={showHomeBtn}
        unlockedCount={unlocked.length}
      />

      {/* Achievement toast — positioned at bottom so it never covers headers, hero copy, or mobile game titles */}
      {badgeToast && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xs -translate-x-1/2 rounded-2xl border border-arcade-gold/60 bg-slate-950/95 px-4 py-2.5 shadow-2xl animate-popIn sm:bottom-5 sm:left-auto sm:right-5 sm:translate-x-0"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl">
              {ALL_ACHIEVEMENTS.find((a) => a.id === badgeToast)?.icon ?? '🏆'}
            </span>
            <div>
              <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-arcade-gold">
                <Award className="h-3 w-3" />
                {t.achievements.justUnlocked}
              </p>
              <p className="font-display text-sm font-bold text-white">
                {t.achievements.items[badgeToast].name}
              </p>
            </div>
          </div>
        </div>
      )}

      {(party.error === 'KICKED' || party.error === 'SESSION_EXPIRED') && !inPartyRoom && (
        <div
          aria-live="polite"
          className="flex items-center justify-center gap-3 bg-arcade-coral/15 border-b border-arcade-coral/40 py-2 px-4 text-center text-xs font-semibold text-arcade-coral"
        >
          <span>
            {party.error === 'KICKED' ? t.party.kickedNotice : t.party.errors.SESSION_EXPIRED}
          </span>
          <button
            type="button"
            onClick={() => party.setError(null)}
            className="underline opacity-80 hover:opacity-100"
          >
            {t.app.close}
          </button>
        </div>
      )}

      {party.reconnecting && (
        <div className="bg-arcade-blue/20 border-b border-arcade-blue/40 py-2 text-center text-xs font-semibold text-arcade-blue">
          {t.party.reconnecting}
        </div>
      )}

      {inPartyRoom && !party.connected && !party.reconnecting && (
        <div
          role="alert"
          className="flex items-center justify-center gap-3 bg-arcade-gold/15 border-b border-arcade-gold/40 py-2 px-4 text-center text-xs font-semibold text-arcade-gold"
        >
          <span>
            {party.reconnectFailed ? t.party.errors.CONNECTION_ERROR : t.party.disconnectedBanner}
          </span>
          {party.reconnectFailed && (
            <button
              type="button"
              onClick={party.retryConnect}
              className="rounded-lg border border-arcade-gold/50 bg-arcade-gold/20 px-2.5 py-0.5 text-[11px] font-bold hover:bg-arcade-gold/30"
            >
              {t.app.playAgain}
            </button>
          )}
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        <Suspense
          fallback={
            <div className="py-20 text-center text-sm font-semibold text-slate-400">{t.app.loading}</div>
          }
        >
          {inPartyRoom && party.roomState && party.playerId ? (
            <PartyLobby
              room={party.roomState}
              playerId={party.playerId}
              reactions={party.reactions}
              error={party.error}
              serverTimeOffsetMs={party.serverTimeOffsetMs}
              onUpdateSettings={party.updateSettings}
              onStartGame={party.startGame}
              onReturnToLobby={party.returnToLobby}
              onLeaveRoom={party.leaveRoom}
              onKickPlayer={party.kickPlayer}
              onSkipRound={party.skipRound}
              onTriviaAnswer={party.submitTriviaAnswer}
              onImposterReady={party.imposterReadyToVote}
              onImposterVote={party.imposterVote}
              onLikelyVote={party.submitLikelyVote}
              onDuelTap={party.submitDuelTap}
              onC4Move={party.submitC4Move}
              onBombSubmit={party.submitBombWord}
              onBluffSubmit={party.submitBluffText}
              onBluffVote={party.submitBluffVote}
              onSendStroke={party.sendDrawStroke}
              onSendPreview={party.sendDrawPreview}
              onUndoStroke={party.sendDrawUndo}
              onClearCanvas={party.sendDrawClear}
              onSubmitGuess={party.submitDrawGuess}
              onReact={party.sendReaction}
              subscribeStroke={party.subscribeDrawStroke}
              subscribePreview={party.subscribeDrawPreview}
              subscribeUndo={party.subscribeDrawUndo}
              subscribeClear={party.subscribeDrawClear}
            />
          ) : view === 'breaker' ? (
            <CyberBreakerGame />
          ) : view === '2048' ? (
            <Game2048 />
          ) : view === 'reflex' ? (
            <ReflexGame />
          ) : view === 'wordle' ? (
            <WordleGame />
          ) : view === 'memory' ? (
            <MemoryGame />
          ) : view === 'c4' ? (
            <ConnectFourGame onPlayOnline={() => openHostModal('c4')} />
          ) : view === 'othello' ? (
            <OthelloGame />
          ) : view === 'snake' ? (
            <SnakeGame />
          ) : view === 'mines' ? (
            <MinesweeperGame />
          ) : (
            <div className="space-y-8 sm:space-y-12">
              {/* Editorial Hero */}
              <motion.section
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                className="relative mx-auto max-w-4xl text-center pt-2 sm:pt-4"
              >
                <div className="pointer-events-none aurora-glow absolute left-1/2 top-0 -z-10 h-44 w-72 -translate-x-1/2 rounded-full bg-gradient-to-r from-arcade-blue/20 via-arcade-purple/20 to-arcade-coral/15 blur-3xl sm:w-[36rem]" />

                <span className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-400/[0.08] px-4 py-1.5 text-[11px] font-bold tracking-[0.16em] text-sky-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
                  <Sparkles className="h-3.5 w-3.5 text-arcade-blue" />
                  {t.home.heroEyebrow}
                </span>

                <h1 className="mt-5 font-display text-4xl font-bold tracking-[-0.03em] leading-[1.06] sm:text-6xl gradient-text-hero">
                  {t.home.heroTitle}
                </h1>

                <p className="mt-4 text-sm text-slate-300/90 sm:text-lg leading-relaxed max-w-2xl mx-auto">
                  {t.home.heroSubtitle}
                </p>

                {/* Platform capability ribbon */}
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-sm">
                    <span className="live-dot text-arcade-blue" aria-hidden="true" />
                    {language === 'sv' ? '8 PartyBox live' : '8 PartyBox Live'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-sm">
                    <WifiOff className="h-3.5 w-3.5 text-arcade-neon" />
                    {language === 'sv' ? '9 offline PWA' : '9 Offline PWA'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-sm">
                    <Cpu className="h-3.5 w-3.5 text-amber-300" />
                    Rust + WASM AI
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-sm">
                    <QrCode className="h-3.5 w-3.5 text-arcade-purple" />
                    SV · EN
                  </span>
                </div>
              </motion.section>

              {/* PartyBox — Flagship Showcase */}
              <motion.section
                data-testid="partybox-section"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                className="glass-panel relative overflow-hidden p-5 sm:p-8"
              >
                {/* Top specular accent bar & ambient glow */}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-blue/70 to-transparent" />
                <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-arcade-blue/15 blur-3xl" />
                <div className="pointer-events-none absolute -left-20 -bottom-24 h-64 w-64 rounded-full bg-arcade-coral/12 blur-3xl" />

                <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-4">
                    <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-arcade-blue/35 bg-gradient-to-br from-arcade-blue/25 to-sky-600/10 text-arcade-blue shadow-[0_0_28px_-6px_rgba(56,189,248,0.6),inset_0_1px_0_rgba(255,255,255,0.2)]">
                      <Users className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                          {t.home.partyboxTitle}
                        </h2>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-sky-300">
                          <span className="live-dot text-sky-300" aria-hidden="true" />
                          <Tv className="h-3 w-3 text-arcade-coral" />
                          LIVE
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-300/90 max-w-xl">{t.home.partyboxDesc}</p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                        {t.home.partyboxFeatures.map((feat) => (
                          <span key={feat} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300/90">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-arcade-blue" />
                            {feat}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row lg:shrink-0">
                    <button
                      data-testid="open-host-modal"
                      onClick={() => openHostModal('trivia')}
                      className="btn-primary py-3 px-6 whitespace-nowrap"
                    >
                      {t.home.createRoomBtn}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      data-testid="open-join-modal"
                      onClick={() => {
                        party.setError(null);
                        soundManager.click();
                        setJoinModalOpen(true);
                      }}
                      className="btn-coral py-3 px-6 whitespace-nowrap"
                    >
                      {t.home.joinRoomBtn}
                    </button>
                  </div>
                </div>

                {/* Clickable 8-card PartyBox game grid (4x2 desktop/tablet, 2x4 mobile) */}
                <div className="relative mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                  {(
                    [
                      {
                        key: 'trivia',
                        game: 'trivia',
                        emoji: '⚡',
                        iconBg: 'from-sky-500/25 to-blue-600/10 border-sky-400/25',
                        accent: 'hover:border-arcade-blue/60 hover:shadow-[0_16px_36px_-18px_rgba(56,189,248,0.5)]',
                      },
                      {
                        key: 'imposter',
                        game: 'imposter',
                        emoji: '🕵️',
                        iconBg: 'from-violet-500/25 to-purple-600/10 border-violet-400/25',
                        accent: 'hover:border-arcade-purple/60 hover:shadow-[0_16px_36px_-18px_rgba(167,139,250,0.5)]',
                      },
                      {
                        key: 'draw',
                        game: 'draw',
                        emoji: '🎨',
                        iconBg: 'from-rose-500/25 to-pink-600/10 border-rose-400/25',
                        accent: 'hover:border-arcade-coral/60 hover:shadow-[0_16px_36px_-18px_rgba(255,107,122,0.5)]',
                      },
                      {
                        key: 'likely',
                        game: 'likely',
                        emoji: '👀',
                        iconBg: 'from-amber-400/25 to-orange-500/10 border-amber-400/25',
                        accent: 'hover:border-arcade-gold/60 hover:shadow-[0_16px_36px_-18px_rgba(251,191,36,0.45)]',
                      },
                      {
                        key: 'duel',
                        game: 'duel',
                        emoji: '🏁',
                        iconBg: 'from-lime-400/25 to-emerald-500/10 border-lime-400/25',
                        accent: 'hover:border-arcade-neon/60 hover:shadow-[0_16px_36px_-18px_rgba(163,230,53,0.45)]',
                      },
                      {
                        key: 'bomb',
                        game: 'bomb',
                        emoji: '💣',
                        iconBg: 'from-orange-500/25 to-red-600/10 border-orange-400/25',
                        accent: 'hover:border-arcade-coral/60 hover:shadow-[0_16px_36px_-18px_rgba(255,107,122,0.5)]',
                      },
                      {
                        key: 'bluff',
                        game: 'bluff',
                        emoji: '🎭',
                        iconBg: 'from-fuchsia-500/25 to-purple-600/10 border-fuchsia-400/25',
                        accent: 'hover:border-arcade-purple/60 hover:shadow-[0_16px_36px_-18px_rgba(167,139,250,0.5)]',
                      },
                      {
                        key: 'c4Online',
                        game: 'c4',
                        emoji: '🔵',
                        iconBg: 'from-cyan-500/25 to-blue-600/10 border-cyan-400/25',
                        accent: 'hover:border-sky-400/60 hover:shadow-[0_16px_36px_-18px_rgba(56,189,248,0.5)]',
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => openHostModal(item.game)}
                      className={`game-tile group flex flex-col items-start gap-2.5 p-3.5 text-left cursor-pointer sm:p-4 ${item.accent}`}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <span
                          className={`flex h-10 w-10 items-center justify-center rounded-xl border bg-gradient-to-br text-xl transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3 ${item.iconBg}`}
                        >
                          {item.emoji}
                        </span>
                        <ArrowUpRight className="h-4 w-4 text-slate-600 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-300" />
                      </div>
                      <div className="min-w-0 w-full">
                        <p className="font-display text-sm font-bold text-white leading-snug truncate">
                          {t.home.games[item.key].name}
                        </p>
                        <p className="mt-1 hidden text-[11px] leading-relaxed text-slate-400 sm:line-clamp-2">
                          {t.home.games[item.key].desc}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </motion.section>

              {/* Pocket Arcade — Flagship Showcase matching PartyBox */}
              <motion.section
                data-testid="pocket-arcade-section"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                className="glass-panel relative overflow-hidden p-5 sm:p-8"
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-neon/65 to-transparent" />
                <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-arcade-neon/12 blur-3xl" />
                <div className="pointer-events-none absolute -left-20 -bottom-24 h-64 w-64 rounded-full bg-arcade-blue/10 blur-3xl" />

                <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-4">
                    <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-arcade-neon/35 bg-gradient-to-br from-arcade-neon/25 to-emerald-600/10 text-arcade-neon shadow-[0_0_28px_-6px_rgba(163,230,53,0.5),inset_0_1px_0_rgba(255,255,255,0.2)]">
                      <Gamepad2 className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                          {t.home.arcadeTitle}
                        </h2>
                        <span className="inline-flex items-center gap-1 rounded-full border border-arcade-neon/35 bg-arcade-neon/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-arcade-neon">
                          <Zap className="h-3 w-3" />
                          PWA · OFFLINE
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-300/90 max-w-xl">{t.home.arcadeDesc}</p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                        {t.home.arcadeFeatures.map((feat) => (
                          <span key={feat} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300/90">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-arcade-neon" />
                            {feat}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Clean category filter pills */}
                  <div
                    className="flex flex-nowrap items-center gap-1 overflow-x-auto max-w-full shrink-0 rounded-xl border border-white/[0.08] bg-[#080c18]/90 p-1 shadow-inner self-start lg:self-auto"
                    role="group"
                    aria-label={t.home.arcadeTitle}
                  >
                    {(
                      [
                        { id: 'all', label: t.home.filterAll },
                        { id: 'action', label: t.home.filterAction },
                        { id: 'puzzle', label: t.home.filterPuzzle },
                        { id: 'strategy', label: t.home.filterStrategy },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={arcadeFilter === f.id}
                        onClick={() => {
                          soundManager.click();
                          setArcadeFilter(f.id);
                        }}
                        className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                          arcadeFilter === f.id
                            ? 'bg-gradient-to-b from-lime-300 to-arcade-neon text-slate-950 shadow-[0_2px_12px_-2px_rgba(163,230,53,0.55)]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clickable 9-card Pocket Arcade game grid */}
                <div className="relative mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                  {(
                    [
                      {
                        id: 'breaker' as const,
                        key: 'breaker' as const,
                        category: 'action' as const,
                        icon: '🚀',
                        iconBg: 'from-rose-500/25 to-orange-500/10 border-rose-400/25',
                        badge: t.home.badgeNew,
                        badgeClass: 'border-arcade-coral/40 bg-arcade-coral/15 text-arcade-coral',
                        accent: 'hover:border-arcade-coral/60 hover:shadow-[0_16px_36px_-18px_rgba(255,107,122,0.5)]',
                      },
                      {
                        id: 'c4' as const,
                        key: 'c4' as const,
                        category: 'strategy' as const,
                        icon: '🦀',
                        iconBg: 'from-amber-500/25 to-orange-600/10 border-amber-400/25',
                        badge: t.home.badgeWasm,
                        badgeClass: 'border-amber-400/40 bg-amber-400/15 text-amber-300',
                        accent: 'hover:border-amber-400/60 hover:shadow-[0_16px_36px_-18px_rgba(251,191,36,0.45)]',
                      },
                      {
                        id: 'othello' as const,
                        key: 'othello' as const,
                        category: 'strategy' as const,
                        icon: '⚫',
                        iconBg: 'from-emerald-500/25 to-teal-600/10 border-emerald-400/25',
                        badge: t.home.badgeWasm,
                        badgeClass: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-300',
                        accent: 'hover:border-emerald-400/60 hover:shadow-[0_16px_36px_-18px_rgba(52,211,153,0.45)]',
                      },
                      {
                        id: '2048' as const,
                        key: 'g2048' as const,
                        category: 'puzzle' as const,
                        icon: '🧩',
                        iconBg: 'from-sky-500/25 to-indigo-500/10 border-sky-400/25',
                        badge: t.home.badgeDaily,
                        badgeClass: 'border-arcade-blue/40 bg-arcade-blue/15 text-arcade-blue',
                        accent: 'hover:border-arcade-blue/60 hover:shadow-[0_16px_36px_-18px_rgba(56,189,248,0.5)]',
                      },
                      {
                        id: 'wordle' as const,
                        key: 'wordle' as const,
                        category: 'puzzle' as const,
                        icon: '📝',
                        iconBg: 'from-lime-500/25 to-emerald-500/10 border-lime-400/25',
                        badge: t.home.badgeDaily,
                        badgeClass: 'border-arcade-neon/40 bg-arcade-lime/15 text-arcade-neon',
                        accent: 'hover:border-arcade-neon/60 hover:shadow-[0_16px_36px_-18px_rgba(163,230,53,0.45)]',
                      },
                      {
                        id: 'reflex' as const,
                        key: 'reflex' as const,
                        category: 'action' as const,
                        icon: '⚡',
                        iconBg: 'from-yellow-400/25 to-amber-500/10 border-yellow-400/25',
                        badge: null,
                        badgeClass: '',
                        accent: 'hover:border-amber-300/60 hover:shadow-[0_16px_36px_-18px_rgba(251,191,36,0.45)]',
                      },
                      {
                        id: 'snake' as const,
                        key: 'snake' as const,
                        category: 'action' as const,
                        icon: '🐍',
                        iconBg: 'from-lime-400/25 to-green-600/10 border-lime-400/25',
                        badge: t.home.badgeCanvas,
                        badgeClass: 'border-arcade-lime/40 bg-arcade-lime/10 text-arcade-neon',
                        accent: 'hover:border-arcade-lime/60 hover:shadow-[0_16px_36px_-18px_rgba(132,204,22,0.45)]',
                      },
                      {
                        id: 'memory' as const,
                        key: 'memory' as const,
                        category: 'puzzle' as const,
                        icon: '🃏',
                        iconBg: 'from-violet-500/25 to-purple-600/10 border-violet-400/25',
                        badge: t.home.badgeDaily,
                        badgeClass: 'border-arcade-purple/40 bg-arcade-purple/15 text-purple-300',
                        accent: 'hover:border-arcade-purple/60 hover:shadow-[0_16px_36px_-18px_rgba(167,139,250,0.5)]',
                      },
                      {
                        id: 'mines' as const,
                        key: 'mines' as const,
                        category: 'strategy' as const,
                        icon: '💣',
                        iconBg: 'from-slate-400/25 to-slate-600/10 border-slate-400/25',
                        badge: null,
                        badgeClass: '',
                        accent: 'hover:border-slate-400/60 hover:shadow-[0_16px_36px_-18px_rgba(148,163,184,0.35)]',
                      },
                    ]
                  )
                    .filter((item) => arcadeFilter === 'all' || item.category === arcadeFilter)
                    .map((item, idx, arr) => {
                      const spanOddLast = arr.length % 2 === 1 && idx === arr.length - 1;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            soundManager.click();
                            navigateView(item.id);
                          }}
                          className={`game-tile group flex flex-col items-start gap-2.5 p-3.5 text-left cursor-pointer sm:p-4 ${item.accent} ${
                            spanOddLast ? 'col-span-2 sm:col-span-1' : ''
                          }`}
                        >
                          <div className="flex w-full items-start justify-between gap-2">
                            <span
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br text-xl transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3 ${item.iconBg}`}
                            >
                              {item.icon}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {item.badge && (
                                <span
                                  className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold tracking-wider whitespace-nowrap ${item.badgeClass}`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              <ArrowUpRight className="hidden h-4 w-4 text-slate-600 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-arcade-neon sm:block" />
                            </div>
                          </div>
                          <div className="min-w-0 w-full">
                            <p className="font-display text-sm font-bold text-white leading-snug truncate">
                              {t.home.games[item.key].name}
                            </p>
                            <p className="mt-1 hidden text-[11px] leading-relaxed text-slate-400 sm:line-clamp-2">
                              {t.home.games[item.key].desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </motion.section>

              {/* Minimal Editorial Footer */}
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-5 pb-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-slate-300">
                    Party<span className="text-arcade-blue">Arcade</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{t.app.tagline}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  {language === 'sv'
                    ? '17 spel · Rust/WASM · Offline PWA'
                    : '17 Games · Rust/WASM · Offline PWA'}
                </span>
              </footer>
            </div>
          )}
        </Suspense>
      </main>

      <HostRoomModal
        open={hostModalOpen}
        onClose={() => setHostModalOpen(false)}
        onSubmit={handleCreateRoom}
        error={party.error}
        busy={busy}
      />

      <JoinRoomModal
        open={joinModalOpen}
        initialCode={joinCodePrefill}
        onClose={() => {
          setJoinModalOpen(false);
          setJoinCodePrefill('');
        }}
        onSubmit={handleJoinRoom}
        error={party.error}
        busy={busy}
      />

      <AchievementsModal
        open={badgesOpen}
        onClose={() => setBadgesOpen(false)}
        unlocked={unlocked}
        onProgressImported={() => setUnlocked(getUnlockedAchievements())}
      />
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <PartyArcadeApp />
    </LanguageProvider>
  );
}
