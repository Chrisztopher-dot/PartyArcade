import { motion } from 'framer-motion';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Gamepad2,
  QrCode,
  Sparkles,
  Tv,
  Users,
  Zap,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AchievementsModal } from './components/AchievementsModal';
import { Header } from './components/Header';
import { HostRoomModal, JoinRoomModal } from './components/RoomModals';
import { usePartySocket } from './hooks/usePartySocket';

// Code-split heavy game views for faster initial mobile load
const Game2048 = lazy(() => import('./games/arcade/Game2048').then((m) => ({ default: m.Game2048 })));
const ReflexGame = lazy(() => import('./games/arcade/ReflexGame').then((m) => ({ default: m.ReflexGame })));
const WordleGame = lazy(() => import('./games/arcade/WordleGame').then((m) => ({ default: m.WordleGame })));
const MemoryGame = lazy(() => import('./games/arcade/MemoryGame').then((m) => ({ default: m.MemoryGame })));
const ConnectFourGame = lazy(() =>
  import('./games/arcade/ConnectFourGame').then((m) => ({ default: m.ConnectFourGame }))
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
const VALID_ARCADE_GAMES: ReadonlySet<string> = new Set([
  '2048',
  'reflex',
  'wordle',
  'memory',
  'c4',
  'snake',
  'mines',
]);

function readInitialView(): ViewMode {
  if (typeof window === 'undefined') return 'home';
  const param = new URLSearchParams(window.location.search).get('game');
  return param && VALID_ARCADE_GAMES.has(param) ? (param as ArcadeGameType) : 'home';
}

function PartyArcadeApp() {
  const { t } = useI18n();
  const party = usePartySocket();
  const [view, setView] = useState<ViewMode>(readInitialView);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [hostInitialGame, setHostInitialGame] = useState<GameType>('trivia');
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinCodePrefill, setJoinCodePrefill] = useState('');
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState<AchievementId[]>(() => getUnlockedAchievements());
  const [badgeToast, setBadgeToast] = useState<AchievementId | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const navigateView = useCallback((next: ViewMode) => {
    setView(next);
    const url = new URL(window.location.href);
    if (next === 'home') {
      url.searchParams.delete('game');
    } else {
      url.searchParams.set('game', next);
      url.searchParams.delete('room');
    }
    window.history.pushState({ view: next }, '', url.pathname + url.search);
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
      window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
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

  return (
    <div className="min-h-screen neo-grid-bg flex flex-col">
      <Header
        onGoHome={handleGoHome}
        onOpenBadges={() => setBadgesOpen(true)}
        showHomeButton={showHomeBtn}
        unlockedCount={unlocked.length}
      />

      {/* Achievement toast — positioned below header so it never covers mobile controls or keyboard */}
      {badgeToast && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[68px] z-50 w-[calc(100%-2rem)] max-w-xs -translate-x-1/2 glass-panel border-arcade-gold/60 bg-arcade-surface/95 px-4 py-2.5 shadow-2xl animate-popIn sm:left-auto sm:right-5 sm:top-20 sm:translate-x-0"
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

      {party.error === 'KICKED' && !inPartyRoom && (
        <div
          aria-live="polite"
          className="bg-arcade-coral/15 border-b border-arcade-coral/40 py-2 text-center text-xs font-semibold text-arcade-coral"
        >
          {t.party.kickedNotice}
        </div>
      )}

      {party.reconnecting && (
        <div className="bg-arcade-blue/20 border-b border-arcade-blue/40 py-2 text-center text-xs font-semibold text-arcade-blue">
          {t.party.reconnecting}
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
          ) : view === 'snake' ? (
            <SnakeGame />
          ) : view === 'mines' ? (
            <MinesweeperGame />
          ) : (
            <div className="space-y-10">
              {/* Hero */}
              <motion.section
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="mx-auto max-w-3xl text-center"
              >
                <span className="inline-flex items-center gap-1.5 rounded-full border border-arcade-blue/40 bg-arcade-blue/10 px-3.5 py-1 text-xs font-bold tracking-widest text-arcade-blue">
                  <Sparkles className="h-3.5 w-3.5" />
                  {t.home.heroEyebrow}
                </span>
                <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                  {t.home.heroTitle}
                </h1>
                <p className="mt-4 text-base text-slate-300 sm:text-lg leading-relaxed">
                  {t.home.heroSubtitle}
                </p>
              </motion.section>

              {/* Dual Mode Hub Cards */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* PartyBox Card */}
                <motion.section
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.05 }}
                  className="glass-panel relative overflow-hidden border-arcade-blue/40 p-6 sm:p-8 flex flex-col justify-between"
                >
                  <div className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-arcade-blue/15 blur-3xl pointer-events-none" />
                  <div>
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-arcade-blue/15 text-arcade-blue shadow-glowBlue">
                        <Users className="h-6 w-6" />
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-arcade-card border border-arcade-border px-3 py-1 text-xs font-semibold text-slate-300">
                        <Tv className="h-3.5 w-3.5 text-arcade-coral" />
                        <QrCode className="h-3.5 w-3.5 text-arcade-blue" />
                        LIVE
                      </span>
                    </div>
                    <h2 className="font-display text-3xl font-bold text-white">{t.home.partyboxTitle}</h2>
                    <p className="mt-2 text-sm text-slate-300 sm:text-base">{t.home.partyboxDesc}</p>

                    <ul className="mt-4 space-y-1.5">
                      {t.home.partyboxFeatures.map((feat) => (
                        <li key={feat} className="flex items-center gap-2 text-sm text-slate-200">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-arcade-blue" />
                          {feat}
                        </li>
                      ))}
                    </ul>

                    <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {(['trivia', 'imposter', 'draw', 'likely', 'duel', 'c4Online'] as const).map((g) => {
                        const emoji = {
                          trivia: '⚡',
                          imposter: '🕵️',
                          draw: '🎨',
                          likely: '👀',
                          duel: '🏁',
                          c4Online: '🔵',
                        }[g];
                        return (
                          <div key={g} className="rounded-xl border border-arcade-border bg-arcade-card/60 p-3">
                            <span className="text-xl">{emoji}</span>
                            <p className="mt-1 text-xs font-bold text-white">{t.home.games[g].name}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                    <button
                      data-testid="open-host-modal"
                      onClick={() => openHostModal('trivia')}
                      className="btn-primary flex-1 py-3.5"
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
                      className="btn-coral flex-1 py-3.5"
                    >
                      {t.home.joinRoomBtn}
                    </button>
                  </div>
                </motion.section>

                {/* Pocket Arcade Card */}
                <motion.section
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.1 }}
                  className="glass-panel relative overflow-hidden border-arcade-neon/35 p-6 sm:p-8 flex flex-col justify-between"
                >
                  <div className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-arcade-neon/10 blur-3xl pointer-events-none" />
                  <div>
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-arcade-neon/15 text-arcade-neon shadow-glowLime">
                        <Gamepad2 className="h-6 w-6" />
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-arcade-lime/10 border border-arcade-neon/40 px-3 py-1 text-xs font-bold text-arcade-neon">
                        <Zap className="h-3.5 w-3.5" />
                        PWA · OFFLINE
                      </span>
                    </div>
                    <h2 className="font-display text-3xl font-bold text-white">{t.home.arcadeTitle}</h2>
                    <p className="mt-2 text-sm text-slate-300 sm:text-base">{t.home.arcadeDesc}</p>

                    <div className="mt-5 grid grid-cols-1 gap-3">
                      {(
                        [
                          { id: '2048' as const, key: 'g2048' as const, icon: '🧩', accent: 'hover:border-arcade-blue' },
                          { id: 'reflex' as const, key: 'reflex' as const, icon: '⚡', accent: 'hover:border-arcade-coral' },
                          { id: 'wordle' as const, key: 'wordle' as const, icon: '📝', accent: 'hover:border-arcade-neon' },
                          { id: 'memory' as const, key: 'memory' as const, icon: '🃏', accent: 'hover:border-arcade-purple' },
                          { id: 'c4' as const, key: 'c4' as const, icon: '🦀', accent: 'hover:border-amber-400' },
                          { id: 'snake' as const, key: 'snake' as const, icon: '🐍', accent: 'hover:border-arcade-lime' },
                          { id: 'mines' as const, key: 'mines' as const, icon: '💣', accent: 'hover:border-arcade-coral' },
                        ]
                      ).map((item) => (
                        <button
                          key={item.id}
                          onClick={() => {
                            soundManager.click();
                            navigateView(item.id);
                          }}
                          className={`flex items-center justify-between gap-4 rounded-2xl border border-arcade-border bg-arcade-card/80 p-4 text-left transition-all ${item.accent} hover:bg-arcade-card group`}
                        >
                          <div className="flex items-center gap-3.5">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-arcade-bg text-2xl">
                              {item.icon}
                            </span>
                            <div>
                              <h3 className="font-display text-lg font-bold text-white">
                                {t.home.games[item.key].name}
                              </h3>
                              <p className="text-xs text-slate-300 sm:text-sm">
                                {t.home.games[item.key].desc}
                              </p>
                            </div>
                          </div>
                          <ArrowRight className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-white" />
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.section>
              </div>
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
        onClose={() => setJoinModalOpen(false)}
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
