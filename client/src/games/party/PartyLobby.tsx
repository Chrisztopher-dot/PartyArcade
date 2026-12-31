import {
  Check,
  Copy,
  Download,
  Eye,
  Link2,
  LogOut,
  Monitor,
  Play,
  Share2,
  Sparkles,
  UserX,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { ReactionBar, ReactionOverlay } from '../../components/ReactionOverlay';
import type { RoomSettingsUpdate } from '../../hooks/usePartySocket';
import { useI18n } from '../../i18n/LanguageContext';
import type {
  DrawPreviewSegment,
  DrawStroke,
  FloatingReaction,
  GameType,
  PublicRoomState,
  TriviaCategory,
  TriviaDifficulty,
} from '../../types';
import { copyText } from '../../utils/clipboard';
import {
  decodePackFromHash,
  encodePackToHash,
  isSixCharShareCode,
} from '../../utils/packShare';
import { soundManager } from '../../utils/soundManager';
import { speechManager } from '../../utils/speechManager';
import { BluffView } from './BluffView';
import { ConnectFourPartyView } from './ConnectFourPartyView';
import { DrawGuessView } from './DrawGuessView';
import { ImposterView } from './ImposterView';
import { MostLikelyView } from './MostLikelyView';
import { OrdbombView } from './OrdbombView';
import { ReactionDuelView } from './ReactionDuelView';
import { TriviaView } from './TriviaView';

interface PartyLobbyProps {
  room: PublicRoomState;
  playerId: string;
  reactions: FloatingReaction[];
  error: string | null;
  serverTimeOffsetMs: number;
  onUpdateSettings: (updates: RoomSettingsUpdate) => Promise<{ ok: boolean; error?: string }>;
  onStartGame: (game?: GameType) => void;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
  onKickPlayer: (targetId: string) => void;
  onSkipRound: () => void;
  onTriviaAnswer: (optionIndex: number) => void;
  onImposterReady: (force?: boolean) => void;
  onImposterVote: (targetId: string) => void;
  onLikelyVote: (targetId: string) => void;
  onDuelTap: (clientElapsedMs?: number) => void;
  onC4Move: (col: number) => void;
  onBombSubmit: (word: string) => Promise<{ ok: boolean; error?: string; points?: number; word?: string }>;
  onBluffSubmit: (text: string) => Promise<{ ok: boolean; error?: string }>;
  onBluffVote: (optionId: string) => Promise<{ ok: boolean; error?: string }>;
  onSendStroke: (stroke: DrawStroke, onAck?: (res: { ok: boolean; error?: string }) => void) => void;
  onSendPreview: (seg: DrawPreviewSegment) => void;
  onUndoStroke: () => void;
  onClearCanvas: () => void;
  onSubmitGuess: (text: string) => Promise<{ ok: boolean; isCorrect?: boolean; error?: string }>;
  onReact: (emoji: string) => void;
  subscribeStroke: (fn: (stroke: DrawStroke) => void) => () => void;
  subscribePreview: (fn: (seg: DrawPreviewSegment) => void) => () => void;
  subscribeUndo: (fn: (strokeId: string) => void) => () => void;
  subscribeClear: (fn: () => void) => () => void;
}

const CATEGORIES: TriviaCategory[] = [
  'any',
  'general',
  'science',
  'history',
  'geography',
  'entertainment',
  'sports',
  'culture',
];
const DIFFICULTIES: TriviaDifficulty[] = ['any', 'easy', 'medium', 'hard'];
const GAME_KEYS: GameType[] = ['trivia', 'imposter', 'draw', 'likely', 'duel', 'bomb', 'bluff', 'c4'];

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function buildHostAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const pid = sessionStorage.getItem('partyarcade:playerId');
    const token = sessionStorage.getItem('partyarcade:sessionToken');
    if (pid && token) {
      headers.Authorization = `Bearer ${token}`;
      headers['X-Player-Id'] = pid;
    }
  } catch {
    // ignore storage errors
  }
  return headers;
}

interface ThemePresetMeta {
  id: string;
  emoji: string;
  title: string;
}

export function PartyLobby(props: PartyLobbyProps) {
  const { room, playerId, reactions, error, serverTimeOffsetMs } = props;
  const { language, t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [customWordsDraft, setCustomWordsDraft] = useState(room.settings.customWords?.join(', ') ?? '');
  const [aiTopic, setAiTopic] = useState('');
  const [aiStatus, setAiStatus] = useState<{ text: string; tone: 'ok' | 'info' | 'warn' } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [llmEnabled, setLlmEnabled] = useState<boolean | null>(null);
  const [presets, setPresets] = useState<ThemePresetMeta[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [importDraft, setImportDraft] = useState('');
  const [shareStatus, setShareStatus] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(() => speechManager.isEnabled());
  const [globalMuted, setGlobalMuted] = useState(() => soundManager.isMuted());
  const voiceSupported = speechManager.isSupported();

  const customWordsKey = (room.settings.customWords ?? []).join('\0');
  const lastSyncedWordsKeyRef = useRef<string>(customWordsKey);

  useEffect(() => {
    if (customWordsKey === lastSyncedWordsKeyRef.current) return;
    lastSyncedWordsKeyRef.current = customWordsKey;
    const activeEl = document.activeElement;
    if (activeEl?.id === 'setting-custom-words') return;
    setCustomWordsDraft(room.settings.customWords?.join(', ') ?? '');
  }, [customWordsKey, room.settings.customWords]);

  // Auto-import `#pack=...` hash when a host opens a shared theme pack URL in lobby
  useEffect(() => {
    if (room.hostPlayerId !== playerId || room.phase !== 'lobby' || !window.location.hash.includes('pack=')) return;
    let active = true;
    void decodePackFromHash(window.location.hash).then(async (pack) => {
      if (!active || !pack || pack.words.length === 0) return;
      const updates: RoomSettingsUpdate = { customWords: pack.words };
      if (pack.kind === 'draw' || pack.kind === 'imposter') {
        updates.selectedGame = pack.kind;
      }
      const res = await props.onUpdateSettings(updates);
      if (!active) return;
      if (!res?.ok) {
        setShareStatus({ text: t.party.errors.GAME_IN_PROGRESS, tone: 'warn' });
        return;
      }
      setCustomWordsDraft(pack.words.join(', '));
      setShareStatus({ text: t.party.packShareImported, tone: 'ok' });
      const url = new URL(window.location.href);
      url.hash = '';
      window.history.replaceState({}, '', url.pathname + url.search);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.hostPlayerId, room.phase, playerId]);

  useEffect(() => {
    const unsubVoice = speechManager.subscribe(setVoiceEnabled);
    const unsubMute = soundManager.subscribeMute(setGlobalMuted);
    return () => {
      unsubVoice();
      unsubMute();
      speechManager.cancel();
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/content/status`)
      .then((r) => r.json())
      .then((d: { llmConfigured?: boolean }) => {
        if (active) setLlmEnabled(Boolean(d.llmConfigured));
      })
      .catch(() => {
        if (active) setLlmEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/packs/presets?lang=${room.settings.language}`)
      .then((r) => r.json())
      .then((d: { presets?: ThemePresetMeta[] }) => {
        if (active && Array.isArray(d.presets)) {
          setPresets(d.presets);
        }
      })
      .catch(() => {
        if (active) setPresets([]);
      });
    return () => {
      active = false;
    };
  }, [room.settings.language]);

  useEffect(() => {
    setActivePresetId(null);
    setAiStatus(null);
  }, [room.settings.language, room.selectedGame]);

  const me = room.players.find((p) => p.id === playerId);
  const isHost = room.hostPlayerId === playerId;
  const isTvHost = isHost && !room.settings.hostIsPlayer && Boolean(me?.isSpectator);
  const isSpectator = Boolean(me?.isSpectator) && !isTvHost;

  const contestants = room.players.filter((p) => !p.isSpectator);
  const spectators = room.players.filter((p) => p.isSpectator && !(p.isHost && !room.settings.hostIsPlayer));

  const joinUrl = `${window.location.origin}/?room=${room.code}`;

  const handleCopyLink = async () => {
    const ok = await copyText(joinUrl);
    if (ok) {
      setCopied(true);
      soundManager.click();
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleSaveCustomWords = () => {
    const words = customWordsDraft
      .split(/[,\n]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
      .slice(0, 60);
    soundManager.click();
    props.onUpdateSettings({ customWords: words });
  };

  const getDraftWords = () =>
    customWordsDraft
      .split(/[,\n]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
      .slice(0, 60);

  const handleCreateShareCode = async () => {
    const words = getDraftWords();
    if (words.length === 0) {
      setShareStatus({ text: t.party.packShareEmpty, tone: 'warn' });
      return;
    }
    setShareBusy(true);
    setShareStatus(null);
    try {
      const kind = room.selectedGame === 'imposter' ? 'imposter' : 'draw';
      const res = await fetch(`${API_BASE}/api/packs/share`, {
        method: 'POST',
        headers: buildHostAuthHeaders(),
        body: JSON.stringify({
          roomCode: room.code,
          title: aiTopic.trim() || undefined,
          language: room.settings.language,
          kind,
          words,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; code?: string; error?: string };
      if (!res.ok || !data.ok || !data.code) {
        if (res.status === 429 || data.error === 'RATE_LIMITED') {
          setShareStatus({ text: t.party.errors.RATE_LIMITED, tone: 'warn' });
        } else {
          setShareStatus({ text: t.party.packShareInvalid, tone: 'warn' });
        }
        return;
      }
      setShareCode(data.code);
      await copyText(data.code);
      setShareStatus({ text: `${t.party.packShareCodeCreated} ${data.code}`, tone: 'ok' });
      soundManager.correct();
    } catch {
      setShareStatus({ text: t.party.errors.CONNECTION_ERROR, tone: 'warn' });
    } finally {
      setShareBusy(false);
    }
  };

  const handleCopyPackHashLink = async () => {
    const words = getDraftWords();
    if (words.length === 0) {
      setShareStatus({ text: t.party.packShareEmpty, tone: 'warn' });
      return;
    }
    try {
      const kind = room.selectedGame === 'imposter' ? 'imposter' : 'draw';
      const hash = await encodePackToHash({
        title: aiTopic.trim() || undefined,
        language: room.settings.language,
        kind,
        words,
      });
      const url = `${window.location.origin}/${hash}`;
      const ok = await copyText(url);
      if (ok) {
        setShareStatus({ text: t.party.packShareLinkCopied, tone: 'ok' });
        soundManager.correct();
      } else {
        setShareStatus({ text: t.party.packShareInvalid, tone: 'warn' });
      }
    } catch {
      setShareStatus({ text: t.party.packShareInvalid, tone: 'warn' });
    }
  };

  const handleImportPack = async () => {
    const raw = importDraft.trim();
    if (!raw) return;
    setShareBusy(true);
    setShareStatus(null);
    try {
      if (raw.includes('pack=')) {
        const decoded = await decodePackFromHash(raw);
        if (!decoded || decoded.words.length === 0) {
          setShareStatus({ text: t.party.packShareInvalid, tone: 'warn' });
          return;
        }
        const updates: RoomSettingsUpdate = { customWords: decoded.words };
        if (decoded.kind === 'draw' || decoded.kind === 'imposter') {
          updates.selectedGame = decoded.kind;
        }
        const okRes = await props.onUpdateSettings(updates);
        if (!okRes?.ok) {
          setShareStatus({
            text: t.party.errors[(okRes?.error ?? 'GENERIC') as keyof typeof t.party.errors] ?? t.party.errors.GENERIC,
            tone: 'warn',
          });
          return;
        }
        setCustomWordsDraft(decoded.words.join(', '));
        setImportDraft('');
        setShareStatus({ text: t.party.packShareImported, tone: 'ok' });
        soundManager.correct();
        return;
      }
      if (isSixCharShareCode(raw)) {
        const code = raw.toUpperCase();
        const res = await fetch(`${API_BASE}/api/packs/share/${code}/apply`, {
          method: 'POST',
          headers: buildHostAuthHeaders(),
          body: JSON.stringify({ roomCode: room.code }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          pack?: { kind?: 'trivia' | 'imposter' | 'draw'; words?: string[]; questions?: unknown[] };
        };
        if (!res.ok || !data.ok || !data.pack) {
          const errKey = data.error as keyof typeof t.party.errors | undefined;
          setShareStatus({
            text: (errKey && t.party.errors[errKey]) || t.party.packShareInvalid,
            tone: 'warn',
          });
          return;
        }
        if (data.pack.kind === 'trivia' && data.pack.questions && data.pack.questions.length > 0) {
          await props.onUpdateSettings({ selectedGame: 'trivia' });
        } else if (data.pack.words && data.pack.words.length > 0) {
          setCustomWordsDraft(data.pack.words.join(', '));
          const updates: RoomSettingsUpdate = { customWords: data.pack.words };
          if (data.pack.kind === 'draw' || data.pack.kind === 'imposter') {
            updates.selectedGame = data.pack.kind;
          }
          await props.onUpdateSettings(updates);
        }
        setImportDraft('');
        setShareStatus({ text: t.party.packShareImported, tone: 'ok' });
        soundManager.correct();
        return;
      }
      setShareStatus({ text: t.party.packShareInvalid, tone: 'warn' });
    } catch {
      setShareStatus({ text: t.party.errors.CONNECTION_ERROR, tone: 'warn' });
    } finally {
      setShareBusy(false);
    }
  };

  const handleToggleVoice = () => {
    if (!voiceSupported) return;
    const next = speechManager.toggleEnabled();
    soundManager.click();
    if (next && !soundManager.isMuted()) {
      speechManager.speak(t.party.voiceEnabledAnnouncement, language);
    }
  };

  const handleLoadPreset = async (presetId: string) => {
    const kind = room.selectedGame === 'trivia' ? 'trivia' : room.selectedGame === 'imposter' ? 'imposter' : 'draw';
    setAiBusy(true);
    setAiStatus(null);
    try {
      const res = await fetch(`${API_BASE}/api/packs/preset`, {
        method: 'POST',
        headers: buildHostAuthHeaders(),
        body: JSON.stringify({
          presetId,
          language: room.settings.language,
          kind,
          amount: kind === 'trivia' ? room.settings.triviaRounds : 12,
          roomCode: room.code,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; words?: string[]; topic?: string };
      if (data.ok) {
        if (data.words && data.words.length > 0) {
          setCustomWordsDraft(data.words.join(', '));
          props.onUpdateSettings({ customWords: data.words });
        }
        setActivePresetId(presetId);
        setAiStatus({ text: t.party.aiPackPresetLoaded, tone: 'ok' });
        soundManager.correct();
      } else {
        setAiStatus({ text: t.party.aiPackFailed, tone: 'warn' });
      }
    } catch {
      setAiStatus({ text: t.party.errors.CONNECTION_ERROR, tone: 'warn' });
    } finally {
      setAiBusy(false);
    }
  };

  const handleGenerateAiPack = async () => {
    const topic = aiTopic.trim();
    if (topic.length < 2) return;
    const kind = room.selectedGame === 'trivia' ? 'trivia' : room.selectedGame === 'imposter' ? 'imposter' : 'draw';
    setAiBusy(true);
    setAiStatus(null);
    try {
      const res = await fetch(`${API_BASE}/api/packs/generate`, {
        method: 'POST',
        headers: buildHostAuthHeaders(),
        body: JSON.stringify({
          topic,
          language: room.settings.language,
          kind,
          amount: kind === 'trivia' ? room.settings.triviaRounds : 12,
          roomCode: room.code,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; words?: string[] };
      if (res.status === 429 || data.error === 'RATE_LIMITED') {
        setAiStatus({ text: t.party.aiPackRateLimited, tone: 'warn' });
      } else if (!data.ok) {
        if (data.error === 'LLM_NOT_CONFIGURED') {
          setLlmEnabled(false);
          setAiStatus({ text: t.party.aiPackMissing, tone: 'info' });
        } else {
          setAiStatus({ text: t.party.aiPackFailed, tone: 'warn' });
        }
      } else {
        if (data.words && data.words.length > 0) {
          setCustomWordsDraft(data.words.join(', '));
          props.onUpdateSettings({ customWords: data.words });
        }
        setActivePresetId(null);
        setAiStatus({ text: t.party.aiPackSuccess, tone: 'ok' });
        soundManager.correct();
      }
    } catch {
      setAiStatus({ text: t.party.errors.CONNECTION_ERROR, tone: 'warn' });
    } finally {
      setAiBusy(false);
    }
  };

  const errorMessage = error
    ? t.party.errors[error as keyof typeof t.party.errors] || t.party.errors.GENERIC
    : null;

  const canStart =
    ((room.selectedGame === 'trivia' || room.selectedGame === 'duel') && contestants.length >= 1) ||
    ((room.selectedGame === 'draw' ||
      room.selectedGame === 'likely' ||
      room.selectedGame === 'c4' ||
      room.selectedGame === 'bomb' ||
      room.selectedGame === 'bluff') &&
      contestants.length >= 2) ||
    (room.selectedGame === 'imposter' && contestants.length >= 3);

  const minHint =
    room.selectedGame === 'trivia'
      ? t.party.minPlayersTrivia
      : room.selectedGame === 'duel'
        ? t.party.minPlayersDuel
        : room.selectedGame === 'draw'
          ? t.party.minPlayersDraw
          : room.selectedGame === 'likely'
            ? t.party.minPlayersLikely
            : room.selectedGame === 'bomb'
              ? t.party.minPlayersBomb
              : room.selectedGame === 'bluff'
                ? t.party.minPlayersBluff
                : room.selectedGame === 'c4'
                  ? t.party.minPlayersC4
                  : t.party.minPlayersImposter;

  const handleRematch = () => {
    soundManager.click();
    props.onStartGame(room.selectedGame);
  };

  const handleRandomNext = () => {
    const eligible = GAME_KEYS.filter((g) => {
      if (g === room.selectedGame) return false;
      if (g === 'imposter') return contestants.length >= 3;
      if (g === 'draw' || g === 'likely' || g === 'c4' || g === 'bomb' || g === 'bluff') {
        return contestants.length >= 2;
      }
      return contestants.length >= 1;
    });
    const next = eligible.length > 0 ? eligible[Math.floor(Math.random() * eligible.length)] : room.selectedGame;
    soundManager.click();
    props.onStartGame(next);
  };

  const gameLabel = (g: GameType) => (g === 'c4' ? t.home.games.c4Online : t.home.games[g]);
  const gameIcons: Record<GameType, string> = {
    trivia: '⚡',
    imposter: '🕵️',
    draw: '🎨',
    likely: '👀',
    duel: '🏁',
    bomb: '💣',
    bluff: '🎭',
    c4: '🔵',
  };

  return (
    <div className="space-y-5 pb-10">
      <ReactionOverlay reactions={reactions} />

      {/* Top Room Bar */}
      <div className="glass-panel relative overflow-hidden flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-blue/60 to-transparent" />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              {t.party.roomCode}
            </span>
            <span
              data-testid="room-code-display"
              className="rounded-xl bg-[#060913] px-3.5 py-1 font-mono text-xl font-bold tracking-[0.24em] text-sky-300 border border-sky-400/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_20px_-6px_rgba(56,189,248,0.5)]"
            >
              {room.code}
            </span>
          </div>
          {isTvHost && (
            <span className="inline-flex items-center gap-1 rounded-full bg-arcade-coral/15 border border-arcade-coral/40 px-2.5 py-0.5 text-xs font-bold text-arcade-coral">
              <Monitor className="h-3.5 w-3.5" />
              {t.party.tvBadge}
            </span>
          )}
          {isTvHost && (
            <button
              type="button"
              disabled={!voiceSupported}
              onClick={handleToggleVoice}
              aria-pressed={voiceSupported && voiceEnabled}
              title={
                !voiceSupported
                  ? t.party.voiceUnsupported
                  : voiceEnabled && globalMuted
                    ? t.party.voiceMutedNote
                    : t.party.voiceTooltip
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                voiceSupported && voiceEnabled && !globalMuted
                  ? 'border-arcade-neon/60 bg-arcade-lime/15 text-arcade-neon'
                  : voiceSupported && voiceEnabled && globalMuted
                    ? 'border-arcade-gold/50 bg-arcade-gold/10 text-arcade-gold'
                    : 'border-arcade-border bg-arcade-card text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              {voiceSupported && voiceEnabled && !globalMuted ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{voiceSupported && voiceEnabled ? t.party.voiceOn : t.party.voiceOff}</span>
            </button>
          )}
          {isSpectator && (
            <span className="inline-flex items-center gap-1 rounded-full bg-arcade-purple/15 border border-arcade-purple/40 px-2.5 py-0.5 text-xs font-bold text-purple-300">
              <Eye className="h-3.5 w-3.5" />
              {t.party.spectatorBadge}
            </span>
          )}
        </div>

        <button onClick={props.onLeaveRoom} className="btn-ghost py-1.5 text-xs text-arcade-coral">
          <LogOut className="h-3.5 w-3.5" />
          {t.party.leaveRoom}
        </button>
      </div>

      {isSpectator && (
        <div className="rounded-xl border border-arcade-purple/40 bg-arcade-purple/10 px-4 py-2 text-center text-sm font-medium text-purple-200">
          {t.party.youAreSpectator}
        </div>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="rounded-xl border border-arcade-coral/40 bg-arcade-coral/10 px-4 py-2.5 text-center text-sm text-arcade-coral"
        >
          {errorMessage}
        </p>
      )}

      {/* Active Game View */}
      {room.phase !== 'lobby' && room.gameState ? (
        <>
          {room.gameState.type === 'trivia' && (
            <TriviaView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onAnswer={props.onTriviaAnswer}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'imposter' && (
            <ImposterView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onReadyToVote={props.onImposterReady}
              onVote={props.onImposterVote}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'draw' && (
            <DrawGuessView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onSendStroke={props.onSendStroke}
              onSendPreview={props.onSendPreview}
              onUndoStroke={props.onUndoStroke}
              onClearCanvas={props.onClearCanvas}
              onSubmitGuess={props.onSubmitGuess}
              onSkipRound={props.onSkipRound}
              subscribeStroke={props.subscribeStroke}
              subscribePreview={props.subscribePreview}
              subscribeUndo={props.subscribeUndo}
              subscribeClear={props.subscribeClear}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'likely' && (
            <MostLikelyView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onVote={props.onLikelyVote}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'duel' && (
            <ReactionDuelView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onTap={props.onDuelTap}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'c4' && (
            <ConnectFourPartyView
              room={room}
              game={room.gameState}
              playerId={playerId}
              onMove={props.onC4Move}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'bomb' && (
            <OrdbombView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              onSubmitWord={props.onBombSubmit}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
          {room.gameState.type === 'bluff' && (
            <BluffView
              room={room}
              game={room.gameState}
              playerId={playerId}
              isTvHost={isTvHost}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onSubmitBluff={props.onBluffSubmit}
              onVote={props.onBluffVote}
              onSkipRound={props.onSkipRound}
              onReturnToLobby={props.onReturnToLobby}
              onRematch={handleRematch}
              onRandomNext={handleRandomNext}
            />
          )}
        </>
      ) : (
        /* Lobby View */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Left: Room Code + QR + Players */}
          <div className="space-y-4">
            <div className="glass-panel relative overflow-hidden flex flex-col items-center p-6 text-center">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-blue/60 to-transparent" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">
                {t.party.scanToJoin}
              </p>
              <div className="mt-3.5 rounded-2xl bg-white p-3.5 shadow-[0_14px_40px_-10px_rgba(56,189,248,0.35)] ring-4 ring-white/10">
                <QRCodeSVG value={joinUrl} size={148} level="M" />
              </div>
              <p className="mt-4 font-mono text-4xl font-bold tracking-[0.28em] bg-gradient-to-r from-sky-200 via-arcade-blue to-violet-300 bg-clip-text text-transparent">
                {room.code}
              </p>
              <button onClick={handleCopyLink} className="btn-ghost mt-3 w-full py-2 text-xs">
                {copied ? <Check className="h-3.5 w-3.5 text-arcade-neon" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? t.app.copied : t.app.copyLink}
              </button>
            </div>

            <div className="glass-panel p-4">
              <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-slate-300">
                <Users className="h-4 w-4 text-arcade-blue" />
                {t.party.players} ({contestants.length}/{room.settings.maxPlayers})
              </h3>
              <div className="space-y-2" data-testid="player-list">
                {contestants.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                      p.connected
                        ? 'border-arcade-border bg-arcade-card'
                        : 'border-arcade-coral/40 bg-arcade-card/40 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{p.avatar}</span>
                      <span className="font-semibold text-white">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.isHost && (
                        <span className="rounded bg-arcade-gold/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-arcade-gold">
                          {t.party.hostBadge}
                        </span>
                      )}
                      {!p.connected && (
                        <span className="rounded bg-arcade-coral/20 px-1.5 py-0.5 text-[10px] font-bold text-arcade-coral">
                          {t.party.offlineTag}
                        </span>
                      )}
                      {isHost && p.id !== playerId && (
                        <button
                          type="button"
                          onClick={() => props.onKickPlayer(p.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-arcade-coral/20 hover:text-arcade-coral transition-colors"
                          aria-label={`${t.party.kickPlayer} ${p.name}`}
                          title={`${t.party.kickPlayer} ${p.name}`}
                        >
                          <UserX className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {spectators.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {t.party.spectators} ({spectators.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {spectators.map((s) => (
                      <span
                        key={s.id}
                        className="rounded-full bg-arcade-card px-2.5 py-1 text-xs text-slate-300"
                      >
                        {s.avatar} {s.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Game Picker & Host Settings */}
          <div className="lg:col-span-2 glass-panel p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-bold text-white">{t.party.selectGame}</h2>
              <div className="flex items-center gap-1 rounded-xl border border-arcade-border bg-arcade-card p-1">
                {(['sv', 'en'] as const).map((lang) => (
                  <button
                    key={lang}
                    disabled={!isHost}
                    onClick={() => props.onUpdateSettings({ language: lang })}
                    className={`rounded-lg px-3 py-1 text-xs font-bold uppercase transition-colors ${
                      room.settings.language === lang
                        ? 'bg-arcade-neon text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {lang === 'sv' ? 'SV' : 'EN'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {GAME_KEYS.map((gameKey) => {
                const selected = room.selectedGame === gameKey;
                const info = gameLabel(gameKey);
                return (
                  <button
                    key={gameKey}
                    disabled={!isHost}
                    onClick={() => {
                      soundManager.click();
                      props.onUpdateSettings({ selectedGame: gameKey });
                    }}
                    className={`game-tile group p-4 text-left ${
                      selected
                        ? '!border-sky-400/75 !bg-gradient-to-br !from-sky-500/20 !to-blue-600/10 shadow-[0_0_28px_-8px_rgba(56,189,248,0.55),inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'hover:border-white/25'
                    } ${isHost ? 'cursor-pointer' : 'disabled:cursor-default'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`flex h-11 w-11 items-center justify-center rounded-xl border text-2xl transition-transform duration-200 ${
                          selected
                            ? 'border-sky-400/40 bg-sky-400/15 scale-105'
                            : 'border-white/[0.08] bg-white/[0.04] group-hover:scale-105'
                        }`}
                      >
                        {gameIcons[gameKey]}
                      </span>
                      {selected && (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-arcade-blue text-slate-950 shadow-sm">
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <h3 className="mt-3 font-display text-lg font-bold text-white">{info.name}</h3>
                    <p className="mt-1 text-xs text-slate-300/85 leading-snug">{info.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Tournament Mode toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-arcade-border bg-arcade-card/50 px-4 py-3">
              <div>
                <p className="font-display text-sm font-bold text-white">
                  🏆 {t.party.tournamentMode}
                  {room.gamesPlayed > 0 && (
                    <span className="ml-2 rounded-full bg-arcade-gold/20 px-2 py-0.5 font-mono text-[10px] text-arcade-gold">
                      {t.party.gamesPlayed}: {room.gamesPlayed}
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-400">{t.party.tournamentDesc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={room.settings.tournamentMode}
                aria-label={t.party.tournamentMode}
                disabled={!isHost}
                onClick={() => {
                  soundManager.click();
                  props.onUpdateSettings({ tournamentMode: !room.settings.tournamentMode });
                }}
                className={`relative h-7 w-12 rounded-full transition-colors ${
                  room.settings.tournamentMode ? 'bg-arcade-neon' : 'bg-slate-700'
                } disabled:opacity-60`}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-slate-950 transition-transform ${
                    room.settings.tournamentMode ? 'left-6' : 'left-1'
                  }`}
                />
              </button>
            </div>

            {/* Per-game settings */}
            {room.selectedGame === 'trivia' && (
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-arcade-border bg-arcade-card/50 p-4 sm:grid-cols-4">
                <div>
                  <label htmlFor="setting-trivia-category" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.category}
                  </label>
                  <select
                    id="setting-trivia-category"
                    disabled={!isHost}
                    value={room.settings.triviaCategory}
                    onChange={(e) =>
                      props.onUpdateSettings({ triviaCategory: e.target.value as TriviaCategory })
                    }
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t.party.categories[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="setting-trivia-difficulty" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.difficulty}
                  </label>
                  <select
                    id="setting-trivia-difficulty"
                    disabled={!isHost}
                    value={room.settings.triviaDifficulty}
                    onChange={(e) =>
                      props.onUpdateSettings({ triviaDifficulty: e.target.value as TriviaDifficulty })
                    }
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {t.party.difficulties[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="setting-trivia-rounds" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.rounds}
                  </label>
                  <select
                    id="setting-trivia-rounds"
                    disabled={!isHost}
                    value={room.settings.triviaRounds}
                    onChange={(e) => props.onUpdateSettings({ triviaRounds: Number(e.target.value) })}
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {[4, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="setting-trivia-seconds" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.roundSeconds}
                  </label>
                  <select
                    id="setting-trivia-seconds"
                    disabled={!isHost}
                    value={room.settings.triviaSeconds ?? 15}
                    onChange={(e) => props.onUpdateSettings({ triviaSeconds: Number(e.target.value) })}
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {[10, 15, 20, 30].map((s) => (
                      <option key={s} value={s}>
                        {s}s
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {room.selectedGame === 'imposter' && (
              <div className="space-y-3 rounded-2xl border border-arcade-border bg-arcade-card/50 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setting-imposter-discuss" className="mb-1 block text-xs font-semibold text-slate-400">
                      {t.party.discussSeconds}
                    </label>
                    <select
                      id="setting-imposter-discuss"
                      disabled={!isHost}
                      value={room.settings.imposterDiscussSeconds ?? 90}
                      onChange={(e) =>
                        props.onUpdateSettings({ imposterDiscussSeconds: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                    >
                      {[60, 90, 120].map((s) => (
                        <option key={s} value={s}>
                          {s}s
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="setting-imposter-count" className="mb-1 block text-xs font-semibold text-slate-400">
                      {t.party.imposterCountLabel}
                    </label>
                    <select
                      id="setting-imposter-count"
                      disabled={!isHost}
                      value={room.settings.imposterCount ?? 1}
                      onChange={(e) =>
                        props.onUpdateSettings({ imposterCount: Number(e.target.value) as 1 | 2 })
                      }
                      className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                    >
                      <option value={1}>1</option>
                      <option value={2}>2 ({t.party.imposterCountHint})</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {room.selectedGame === 'draw' && (
              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-arcade-border bg-arcade-card/50 p-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="setting-draw-rounds" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.drawRoundsLabel}
                  </label>
                  <select
                    id="setting-draw-rounds"
                    disabled={!isHost}
                    value={room.settings.drawRoundsPerPlayer ?? 1}
                    onChange={(e) =>
                      props.onUpdateSettings({ drawRoundsPerPlayer: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="setting-draw-seconds" className="mb-1 block text-xs font-semibold text-slate-400">
                    {t.party.roundSeconds}
                  </label>
                  <select
                    id="setting-draw-seconds"
                    disabled={!isHost}
                    value={room.settings.drawSeconds ?? 60}
                    onChange={(e) => props.onUpdateSettings({ drawSeconds: Number(e.target.value) })}
                    className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white"
                  >
                    {[45, 60, 90].map((s) => (
                      <option key={s} value={s}>
                        {s}s
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {room.selectedGame === 'likely' && (
              <div className="rounded-2xl border border-arcade-border bg-arcade-card/50 p-4">
                <label htmlFor="setting-likely-rounds" className="mb-1 block text-xs font-semibold text-slate-400">
                  {t.party.rounds}
                </label>
                <select
                  id="setting-likely-rounds"
                  disabled={!isHost}
                  value={room.settings.likelyRounds ?? 5}
                  onChange={(e) => props.onUpdateSettings({ likelyRounds: Number(e.target.value) })}
                  className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white sm:w-40"
                >
                  {[5, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {room.selectedGame === 'bluff' && (
              <div className="rounded-2xl border border-arcade-border bg-arcade-card/50 p-4">
                <label htmlFor="setting-bluff-rounds" className="mb-1 block text-xs font-semibold text-slate-400">
                  {t.party.rounds}
                </label>
                <select
                  id="setting-bluff-rounds"
                  disabled={!isHost}
                  value={room.settings.bluffRounds ?? 5}
                  onChange={(e) => props.onUpdateSettings({ bluffRounds: Number(e.target.value) })}
                  className="w-full rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-sm text-white sm:w-40"
                >
                  {[3, 5, 7, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Custom word pack + Optional AI Theme Pack */}
            {isHost && (room.selectedGame === 'draw' || room.selectedGame === 'imposter') && (
              <div className="rounded-2xl border border-arcade-border bg-arcade-card/40 p-4 space-y-2.5">
                <label htmlFor="setting-custom-words" className="block text-xs font-semibold text-slate-300">
                  {t.party.customWordsLabel}
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveCustomWords();
                  }}
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    id="setting-custom-words"
                    type="text"
                    value={customWordsDraft}
                    onChange={(e) => setCustomWordsDraft(e.target.value)}
                    placeholder={t.party.customWordsPlaceholder}
                    className="min-w-0 flex-1 rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-xs text-white placeholder-slate-500"
                  />
                  <button type="submit" className="btn-ghost py-2 text-xs">
                    {t.party.customWordsApply}
                  </button>
                </form>

                {/* Export / Import Shareable Custom Pack */}
                <div className="border-t border-arcade-border/60 pt-2.5 space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Share2 className="h-3.5 w-3.5 text-arcade-blue" />
                    {t.party.packShareTitle}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={shareBusy}
                      onClick={() => void handleCreateShareCode()}
                      className="btn-ghost px-3 py-1.5 text-xs"
                    >
                      <Share2 className="h-3.5 w-3.5 text-arcade-blue" />
                      {t.party.packShareCodeBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyPackHashLink()}
                      className="btn-ghost px-3 py-1.5 text-xs"
                    >
                      <Link2 className="h-3.5 w-3.5 text-arcade-neon" />
                      {t.party.packShareLinkBtn}
                    </button>
                    {shareCode && (
                      <span
                        aria-label={t.party.packShareCodeLabel}
                        className="inline-flex items-center rounded-lg border border-arcade-blue/40 bg-arcade-bg px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-arcade-blue"
                      >
                        {shareCode}
                      </span>
                    )}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleImportPack();
                    }}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      aria-label={t.party.packShareImportPlaceholder}
                      value={importDraft}
                      onChange={(e) => setImportDraft(e.target.value)}
                      placeholder={t.party.packShareImportPlaceholder}
                      className="min-w-0 flex-1 rounded-xl border border-arcade-border bg-arcade-bg px-3 py-1.5 text-xs text-white placeholder-slate-500"
                    />
                    <button
                      type="submit"
                      disabled={shareBusy || importDraft.trim().length < 6}
                      className="btn-ghost px-3 py-1.5 text-xs"
                    >
                      <Download className="h-3.5 w-3.5 text-arcade-purple" />
                      {t.party.packShareImportBtn}
                    </button>
                  </form>
                  {shareStatus && (
                    <p
                      aria-live="polite"
                      className={`text-xs font-medium ${
                        shareStatus.tone === 'ok' ? 'text-arcade-neon' : 'text-arcade-coral'
                      }`}
                    >
                      {shareStatus.text}
                    </p>
                  )}
                </div>
              </div>
            )}

            {isHost &&
              (room.selectedGame === 'trivia' ||
                room.selectedGame === 'draw' ||
                room.selectedGame === 'imposter') && (
                <div className="rounded-2xl border border-arcade-purple/40 bg-arcade-purple/10 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-purple-200">
                      <Sparkles className="h-3.5 w-3.5 text-arcade-gold" />
                      {t.party.aiPackTitle}
                    </p>
                    {llmEnabled === false && (
                      <span className="rounded-full border border-arcade-blue/40 bg-arcade-blue/10 px-2.5 py-0.5 text-[10px] font-semibold text-arcade-blue">
                        {t.party.aiPackLocalBadge}
                      </span>
                    )}
                  </div>

                  {llmEnabled ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleGenerateAiPack();
                      }}
                      className="flex flex-col gap-2 sm:flex-row"
                    >
                      <input
                        type="text"
                        aria-label={t.party.aiPackTitle}
                        value={aiTopic}
                        onChange={(e) => setAiTopic(e.target.value)}
                        placeholder={t.party.aiPackPlaceholder}
                        className="min-w-0 flex-1 rounded-xl border border-arcade-border bg-arcade-bg px-3 py-2 text-xs text-white placeholder-slate-500"
                      />
                      <button
                        type="submit"
                        disabled={aiBusy || aiTopic.trim().length < 2}
                        className="btn-primary py-2 text-xs"
                      >
                        {aiBusy ? t.app.loading : t.party.aiPackBtn}
                      </button>
                    </form>
                  ) : (
                    llmEnabled === false && (
                      <p className="text-xs leading-relaxed text-slate-300">{t.party.aiPackMissing}</p>
                    )
                  )}

                  {presets.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {t.party.aiPackPresetsLabel}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {presets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={aiBusy}
                            onClick={() => void handleLoadPreset(preset.id)}
                            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                              activePresetId === preset.id
                                ? 'border-arcade-neon bg-arcade-lime/20 text-arcade-neon'
                                : 'border-arcade-border bg-arcade-card text-slate-200 hover:border-arcade-purple hover:text-white'
                            }`}
                          >
                            <span aria-hidden="true">{preset.emoji}</span>
                            <span>{preset.title}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {aiStatus && (
                    <p
                      aria-live="polite"
                      className={`text-xs font-medium ${
                        aiStatus.tone === 'ok'
                          ? 'text-arcade-neon'
                          : aiStatus.tone === 'warn'
                            ? 'text-arcade-gold'
                            : 'text-arcade-blue'
                      }`}
                    >
                      {aiStatus.text}
                    </p>
                  )}
                </div>
              )}

            {isHost ? (
              <div className="space-y-2 pt-2">
                <button
                  disabled={!canStart}
                  onClick={() => {
                    soundManager.click();
                    props.onStartGame(room.selectedGame);
                  }}
                  className="btn-lime w-full py-4 text-lg"
                >
                  <Play className="h-5 w-5" />
                  {t.party.startGame}
                </button>
                {!canStart && <p className="text-center text-xs text-slate-400">{minHint}</p>}
              </div>
            ) : (
              <div className="rounded-xl border border-arcade-border bg-arcade-card/60 p-4 text-center text-sm font-medium text-slate-300">
                {t.party.waitingForHost}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reaction bar always accessible in rooms */}
      <div className="flex justify-center">
        <ReactionBar onReact={props.onReact} />
      </div>
    </div>
  );
}
