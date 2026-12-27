import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  DrawPreviewSegment,
  DrawStroke,
  FloatingReaction,
  GameType,
  Language,
  PublicRoomState,
  TriviaCategory,
  TriviaDifficulty,
} from '../types';

const SESSION_ROOM_KEY = 'partyarcade:roomCode';
const SESSION_PLAYER_KEY = 'partyarcade:playerId';
const SESSION_TOKEN_KEY = 'partyarcade:sessionToken';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

export interface PartySession {
  roomCode: string;
  playerId: string;
}

export interface RoomSettingsUpdate {
  language?: Language;
  selectedGame?: GameType;
  tournamentMode?: boolean;
  triviaCategory?: TriviaCategory;
  triviaDifficulty?: TriviaDifficulty;
  triviaRounds?: number;
  triviaSeconds?: number;
  imposterDiscussSeconds?: number;
  imposterCount?: 1 | 2;
  drawRoundsPerPlayer?: number;
  drawSeconds?: number;
  likelyRounds?: number;
  bluffRounds?: number;
  customWords?: string[];
}

export function usePartySocket() {
  const socketRef = useRef<Socket | null>(null);
  const reactionTimersRef = useRef<Set<number>>(new Set());
  const roomStateRef = useRef<PublicRoomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [roomState, setRoomState] = useState<PublicRoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);

  const strokeListenersRef = useRef<Set<(stroke: DrawStroke) => void>>(new Set());
  const previewListenersRef = useRef<Set<(seg: DrawPreviewSegment) => void>>(new Set());
  const undoListenersRef = useRef<Set<(strokeId: string) => void>>(new Set());
  const clearListenersRef = useRef<Set<() => void>>(new Set());

  const applyRoomState = useCallback((state: PublicRoomState) => {
    if (typeof state.serverTime === 'number' && Number.isFinite(state.serverTime)) {
      setServerTimeOffsetMs(state.serverTime - Date.now());
    }
    roomStateRef.current = state;
    setRoomState(state);
  }, []);

  const saveSession = useCallback((roomCode: string, pid: string, sessionToken: string) => {
    try {
      sessionStorage.setItem(SESSION_ROOM_KEY, roomCode);
      sessionStorage.setItem(SESSION_PLAYER_KEY, pid);
      sessionStorage.setItem(SESSION_TOKEN_KEY, sessionToken);
    } catch {
      // ignore storage errors
    }
  }, []);

  const clearSession = useCallback(() => {
    try {
      sessionStorage.removeItem(SESSION_ROOM_KEY);
      sessionStorage.removeItem(SESSION_PLAYER_KEY);
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    let reconnectTimer: number | null = null;
    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const attemptAutoReconnect = () => {
      try {
        const savedRoom = sessionStorage.getItem(SESSION_ROOM_KEY);
        const savedPlayer = sessionStorage.getItem(SESSION_PLAYER_KEY);
        const savedToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
        if (!savedRoom || !savedPlayer || !savedToken) return;

        setReconnecting(true);
        let settled = false;
        clearReconnectTimer();
        reconnectTimer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reconnectTimer = null;
          setReconnecting(false);
        }, 8_000);

        socket.emit(
          'room:reconnect',
          { roomCode: savedRoom, playerId: savedPlayer, sessionToken: savedToken },
          (res: { ok: boolean; playerId?: string; state?: PublicRoomState }) => {
            if (settled) return;
            settled = true;
            clearReconnectTimer();
            setReconnecting(false);
            if (res?.ok && res.state && res.playerId) {
              setPlayerId(res.playerId);
              applyRoomState(res.state);
            } else {
              const hadActiveRoom = Boolean(roomStateRef.current);
              clearSession();
              roomStateRef.current = null;
              setRoomState(null);
              setPlayerId(null);
              if (hadActiveRoom) {
                setError('SESSION_EXPIRED');
              }
            }
          }
        );
      } catch {
        clearReconnectTimer();
        setReconnecting(false);
      }
    };

    socket.on('connect', () => {
      setConnected(true);
      setError(null);
      attemptAutoReconnect();
    });

    socket.on('disconnect', () => {
      clearReconnectTimer();
      setReconnecting(false);
      setConnected(false);
    });

    socket.on('room:state', (state: PublicRoomState) => {
      applyRoomState(state);
    });

    socket.on('room:kicked', () => {
      clearSession();
      roomStateRef.current = null;
      setRoomState(null);
      setPlayerId(null);
      setError('KICKED');
    });

    socket.on('draw:stroke', (stroke: DrawStroke) => {
      strokeListenersRef.current.forEach((fn) => fn(stroke));
    });

    socket.on('draw:preview', (seg: DrawPreviewSegment) => {
      previewListenersRef.current.forEach((fn) => fn(seg));
    });

    socket.on('draw:undo', (payload: { strokeId: string }) => {
      undoListenersRef.current.forEach((fn) => fn(payload.strokeId));
    });

    socket.on('draw:clear', () => {
      clearListenersRef.current.forEach((fn) => fn());
    });

    socket.on('reaction:new', (reaction: FloatingReaction) => {
      setReactions((prev) => [...prev.slice(-18), reaction]);
      const t = window.setTimeout(() => {
        reactionTimersRef.current.delete(t);
        setReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      }, 2800);
      reactionTimersRef.current.add(t);
    });

    const timers = reactionTimersRef.current;
    return () => {
      clearReconnectTimer();
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [applyRoomState, clearSession]);

  const emitAck = useCallback(<T = Record<string, unknown>>(event: string, payload: unknown): Promise<T> => {
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        resolve({ ok: false, error: 'CONNECTION_ERROR' } as T);
        return;
      }
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: 'CONNECTION_ERROR' } as T);
      }, 12_000);
      socket.emit(event, payload, (response: T) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(response);
      });
    });
  }, []);

  const createRoom = useCallback(
    async (params: {
      playerName: string;
      avatar: string;
      language: Language;
      hostIsPlayer: boolean;
      selectedGame: GameType;
    }) => {
      setError(null);
      const res = await emitAck<{
        ok: boolean;
        error?: string;
        roomCode?: string;
        playerId?: string;
        sessionToken?: string;
        state?: PublicRoomState;
      }>('room:create', params);
      if (res.ok && res.roomCode && res.playerId && res.sessionToken && res.state) {
        saveSession(res.roomCode, res.playerId, res.sessionToken);
        setPlayerId(res.playerId);
        applyRoomState(res.state);
        return { ok: true as const };
      }
      const errCode = res.error || 'GENERIC';
      setError(errCode);
      return { ok: false as const, error: errCode };
    },
    [applyRoomState, emitAck, saveSession]
  );

  const joinRoom = useCallback(
    async (params: { roomCode: string; playerName: string; avatar: string }) => {
      setError(null);
      const res = await emitAck<{
        ok: boolean;
        error?: string;
        roomCode?: string;
        playerId?: string;
        sessionToken?: string;
        state?: PublicRoomState;
      }>('room:join', params);
      if (res.ok && res.roomCode && res.playerId && res.sessionToken && res.state) {
        saveSession(res.roomCode, res.playerId, res.sessionToken);
        setPlayerId(res.playerId);
        applyRoomState(res.state);
        return { ok: true as const };
      }
      const errCode = res.error || 'GENERIC';
      setError(errCode);
      return { ok: false as const, error: errCode };
    },
    [applyRoomState, emitAck, saveSession]
  );

  const leaveRoom = useCallback(() => {
    const code = roomState?.code;
    if (code && socketRef.current?.connected) {
      socketRef.current.emit('room:leave', { roomCode: code });
    }
    clearSession();
    roomStateRef.current = null;
    setRoomState(null);
    setPlayerId(null);
    setError(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [clearSession, roomState?.code]);

  const updateSettings = useCallback(
    (updates: RoomSettingsUpdate) => {
      if (!roomState) return;
      return emitAck('room:updateSettings', { roomCode: roomState.code, ...updates });
    },
    [emitAck, roomState]
  );

  const startGame = useCallback(
    async (game?: GameType) => {
      if (!roomState) return { ok: false, error: 'GENERIC' };
      const res = await emitAck<{ ok: boolean; error?: string }>('room:startGame', {
        roomCode: roomState.code,
        game,
      });
      if (!res.ok) setError(res.error || 'GENERIC');
      else setError(null);
      return res;
    },
    [emitAck, roomState]
  );

  const returnToLobby = useCallback(() => {
    if (!roomState) return;
    return emitAck('room:returnToLobby', { roomCode: roomState.code });
  }, [emitAck, roomState]);

  const kickPlayer = useCallback(
    (targetPlayerId: string) => {
      if (!roomState) return;
      return emitAck('room:kick', { roomCode: roomState.code, targetPlayerId });
    },
    [emitAck, roomState]
  );

  const skipRound = useCallback(() => {
    if (!roomState) return;
    return emitAck('room:skipRound', { roomCode: roomState.code });
  }, [emitAck, roomState]);

  const submitTriviaAnswer = useCallback(
    (optionIndex: number) => {
      if (!roomState) return;
      return emitAck('trivia:answer', { roomCode: roomState.code, optionIndex });
    },
    [emitAck, roomState]
  );

  const imposterReadyToVote = useCallback(
    (force?: boolean) => {
      if (!roomState) return;
      return emitAck('imposter:startVoting', {
        roomCode: roomState.code,
        ...(typeof force === 'boolean' ? { force } : {}),
      });
    },
    [emitAck, roomState]
  );

  const imposterVote = useCallback(
    (targetPlayerId: string) => {
      if (!roomState) return;
      return emitAck('imposter:vote', { roomCode: roomState.code, targetPlayerId });
    },
    [emitAck, roomState]
  );

  const submitLikelyVote = useCallback(
    (targetPlayerId: string) => {
      if (!roomState) return;
      return emitAck('likely:vote', { roomCode: roomState.code, targetPlayerId });
    },
    [emitAck, roomState]
  );

  const submitDuelTap = useCallback(
    (clientElapsedMs?: number) => {
      if (!roomState) return;
      return emitAck('duel:tap', {
        roomCode: roomState.code,
        ...(typeof clientElapsedMs === 'number' ? { clientElapsedMs } : {}),
      });
    },
    [emitAck, roomState]
  );

  const submitC4Move = useCallback(
    (col: number) => {
      if (!roomState) return;
      return emitAck('c4:move', { roomCode: roomState.code, col });
    },
    [emitAck, roomState]
  );

  const submitBombWord = useCallback(
    (word: string) => {
      if (!roomState) return Promise.resolve({ ok: false, error: 'GENERIC' });
      return emitAck<{ ok: boolean; error?: string; points?: number; word?: string }>('bomb:submit', {
        roomCode: roomState.code,
        word,
      });
    },
    [emitAck, roomState]
  );

  const submitBluffText = useCallback(
    (text: string) => {
      if (!roomState) return Promise.resolve({ ok: false, error: 'GENERIC' });
      return emitAck<{ ok: boolean; error?: string }>('bluff:submit', {
        roomCode: roomState.code,
        text,
      });
    },
    [emitAck, roomState]
  );

  const submitBluffVote = useCallback(
    (optionId: string) => {
      if (!roomState) return Promise.resolve({ ok: false, error: 'GENERIC' });
      return emitAck<{ ok: boolean; error?: string }>('bluff:vote', {
        roomCode: roomState.code,
        optionId,
      });
    },
    [emitAck, roomState]
  );

  const sendDrawStroke = useCallback(
    (stroke: DrawStroke) => {
      if (!roomState || !socketRef.current) return;
      socketRef.current.emit('draw:stroke', { roomCode: roomState.code, stroke });
    },
    [roomState]
  );

  const sendDrawPreview = useCallback(
    (seg: DrawPreviewSegment) => {
      if (!roomState || !socketRef.current) return;
      socketRef.current.emit('draw:preview', { roomCode: roomState.code, ...seg });
    },
    [roomState]
  );

  const sendDrawClear = useCallback(() => {
    if (!roomState || !socketRef.current) return;
    socketRef.current.emit('draw:clear', { roomCode: roomState.code });
  }, [roomState]);

  const sendDrawUndo = useCallback(() => {
    if (!roomState || !socketRef.current) return;
    socketRef.current.emit('draw:undo', { roomCode: roomState.code });
  }, [roomState]);

  const submitDrawGuess = useCallback(
    (text: string) => {
      if (!roomState) return Promise.resolve({ ok: false, isCorrect: false });
      return emitAck<{ ok: boolean; isCorrect?: boolean; error?: string }>('draw:guess', {
        roomCode: roomState.code,
        text,
      });
    },
    [emitAck, roomState]
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!roomState || !socketRef.current) return;
      socketRef.current.emit('reaction:send', { roomCode: roomState.code, emoji });
    },
    [roomState]
  );

  const subscribeDrawStroke = useCallback((fn: (stroke: DrawStroke) => void) => {
    strokeListenersRef.current.add(fn);
    return () => {
      strokeListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeDrawPreview = useCallback((fn: (seg: DrawPreviewSegment) => void) => {
    previewListenersRef.current.add(fn);
    return () => {
      previewListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeDrawUndo = useCallback((fn: (strokeId: string) => void) => {
    undoListenersRef.current.add(fn);
    return () => {
      undoListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeDrawClear = useCallback((fn: () => void) => {
    clearListenersRef.current.add(fn);
    return () => {
      clearListenersRef.current.delete(fn);
    };
  }, []);

  return {
    connected,
    roomState,
    playerId,
    error,
    setError,
    reconnecting,
    reactions,
    serverTimeOffsetMs,
    createRoom,
    joinRoom,
    leaveRoom,
    updateSettings,
    startGame,
    returnToLobby,
    kickPlayer,
    skipRound,
    submitTriviaAnswer,
    imposterReadyToVote,
    imposterVote,
    submitLikelyVote,
    submitDuelTap,
    submitC4Move,
    submitBombWord,
    submitBluffText,
    submitBluffVote,
    sendDrawStroke,
    sendDrawPreview,
    sendDrawClear,
    sendDrawUndo,
    submitDrawGuess,
    sendReaction,
    subscribeDrawStroke,
    subscribeDrawPreview,
    subscribeDrawUndo,
    subscribeDrawClear,
  };
}
