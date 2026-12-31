import crypto from 'node:crypto';
import { config } from './config.js';
import { logger } from './logger.js';
import { redisStore } from './redisClient.js';
import { clearRoomCustomPacks } from './services/customPackService.js';
import type {
  C4Cell,
  DrawStroke,
  GameType,
  Language,
  Player,
  PublicBluffState,
  PublicBombState,
  PublicC4State,
  PublicDrawState,
  PublicDuelState,
  PublicImposterState,
  PublicLikelyState,
  PublicRoomState,
  PublicTriviaState,
  Room,
  TriviaCategory,
  TriviaDifficulty,
} from './types.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PLAYER_COLORS = [
  '#38bdf8',
  '#ff6b6b',
  '#a3e635',
  '#facc15',
  '#a855f7',
  '#fb923c',
  '#2dd4bf',
  '#f472b6',
];
const ROOM_PREFIX = 'room:';
const DRAW_STROKES_PREFIX = 'draw:strokes:';
const MAX_DRAW_STROKES = 300;
const MAX_ROOM_MEMBERS = 32;

export const C4_ROWS = 6;
export const C4_COLS = 7;

export function createEmptyC4Board(): C4Cell[][] {
  return Array.from({ length: C4_ROWS }, () => Array<C4Cell>(C4_COLS).fill(0));
}

export function dropC4Piece(
  board: C4Cell[][],
  col: number,
  player: 1 | 2
): { board: C4Cell[][]; row: number } | null {
  if (col < 0 || col >= C4_COLS) return null;
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) {
      const next = board.map((row) => [...row]) as C4Cell[][];
      next[r][col] = player;
      return { board: next, row: r };
    }
  }
  return null;
}

export function findC4Winner(board: C4Cell[][]): { winner: 1 | 2; line: Array<[number, number]> } | null {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [-1, 1],
  ];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (p === 0) continue;
      for (const [dr, dc] of dirs) {
        const line: Array<[number, number]> = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || board[nr][nc] !== p) break;
          line.push([nr, nc]);
        }
        if (line.length === 4) return { winner: p, line };
      }
    }
  }
  return null;
}

export function isC4Draw(board: C4Cell[][]): boolean {
  return board[0].every((cell) => cell !== 0);
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function timingSafeEqualToken(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Pure vote tally helper used by Imposter & Most Likely To (exported for unit tests). */
export function tallyVotes(votes: Record<string, string>): {
  counts: Record<string, number>;
  topId: string | null;
  winnerIds: string[];
  isTie: boolean;
} {
  const counts: Record<string, number> = {};
  for (const targetId of Object.values(votes)) {
    counts[targetId] = (counts[targetId] ?? 0) + 1;
  }
  let maxVotes = 0;
  for (const c of Object.values(counts)) {
    if (c > maxVotes) maxVotes = c;
  }
  const winnerIds =
    maxVotes > 0
      ? Object.entries(counts)
          .filter(([, c]) => c === maxVotes)
          .map(([id]) => id)
      : [];
  const isTie = winnerIds.length > 1;
  return {
    counts,
    topId: winnerIds.length === 1 ? winnerIds[0] : null,
    winnerIds,
    isTie,
  };
}

/** Pure scoring helper (exported for unit tests). */
export function calculateTriviaPoints(isCorrect: boolean, remainingMs: number, totalMs: number): number {
  if (!isCorrect) return 0;
  const clamped = Math.max(0, Math.min(remainingMs, totalMs));
  const speedRatio = totalMs > 0 ? clamped / totalMs : 0;
  return Math.round(500 + speedRatio * 500);
}

/** Pure scoring helper for Draw & Guess (exported for unit tests). */
export function calculateDrawGuessPoints(
  guesserOrderIndex: number,
  remainingMs: number,
  totalMs: number
): { guesserPoints: number; drawerPoints: number } {
  const ratio = totalMs > 0 ? Math.max(0, Math.min(remainingMs, totalMs)) / totalMs : 0;
  const orderBonus = Math.max(0, 150 - guesserOrderIndex * 40);
  const guesserPoints = Math.round(250 + ratio * 350 + orderBonus);
  const drawerPoints = 120;
  return { guesserPoints, drawerPoints };
}

/** Pure case/accent/hyphen-tolerant guess matcher (exported for unit tests). */
export function isGuessMatch(guess: string, secretWord: string): boolean {
  const normalize = (s: string) =>
    s
      .trim()
      .normalize('NFC')
      .toLowerCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ');
  const g = normalize(guess);
  const w = normalize(secretWord);
  return g === w || g.replace(/\s+/g, '') === w.replace(/\s+/g, '');
}

/** Compute latency-adjusted Reaction Duel elapsed ms safely. */
export function resolveDuelElapsedMs(serverElapsedMs: number, clientElapsedMs?: number): number {
  const safeServer = Math.max(1, Math.round(serverElapsedMs));
  if (typeof clientElapsedMs !== 'number' || !Number.isFinite(clientElapsedMs)) {
    return safeServer;
  }
  // Allow client monotonic clock to shave up to 350ms of network latency, never below 60ms.
  const floor = Math.max(60, safeServer - 350);
  return Math.round(Math.min(safeServer, Math.max(floor, clientElapsedMs)));
}

class RoomManager {
  async saveRoom(room: Room): Promise<void> {
    room.updatedAt = Date.now();
    await redisStore.set(`${ROOM_PREFIX}${room.code}`, JSON.stringify(room), config.roomTtlSeconds);
  }

  async getRoom(code: string): Promise<Room | null> {
    const raw = await redisStore.get(`${ROOM_PREFIX}${code.toUpperCase()}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Room;
    } catch {
      return null;
    }
  }

  async deleteRoom(code: string): Promise<void> {
    const upper = code.toUpperCase();
    await Promise.all([
      redisStore.del(`${ROOM_PREFIX}${upper}`),
      redisStore.del(`${DRAW_STROKES_PREFIX}${upper}`),
      clearRoomCustomPacks(upper),
    ]);
  }

  async countActiveRooms(): Promise<number> {
    const keys = await redisStore.scanKeys(`${ROOM_PREFIX}*`);
    return keys.filter((k) => !k.startsWith('room:custom')).length;
  }

  // ---------------- Atomic Redis List Ops for Draw Strokes ----------------
  async pushDrawStroke(roomCode: string, stroke: DrawStroke): Promise<number> {
    return redisStore.rPush(
      `${DRAW_STROKES_PREFIX}${roomCode.toUpperCase()}`,
      JSON.stringify(stroke),
      MAX_DRAW_STROKES,
      config.roomTtlSeconds
    );
  }

  async popDrawStroke(roomCode: string): Promise<DrawStroke | null> {
    const raw = await redisStore.lPopRight(`${DRAW_STROKES_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as DrawStroke;
    } catch {
      return null;
    }
  }

  async clearDrawStrokes(roomCode: string): Promise<void> {
    await redisStore.del(`${DRAW_STROKES_PREFIX}${roomCode.toUpperCase()}`);
  }

  async getDrawStrokes(roomCode: string): Promise<DrawStroke[]> {
    const rawList = await redisStore.lRange(`${DRAW_STROKES_PREFIX}${roomCode.toUpperCase()}`, 0, -1);
    const out: DrawStroke[] = [];
    for (const raw of rawList) {
      try {
        out.push(JSON.parse(raw) as DrawStroke);
      } catch {
        // skip corrupted entry
      }
    }
    return out;
  }

  async createRoom(params: {
    socketId: string;
    playerName: string;
    avatar: string;
    language: Language;
    hostIsPlayer: boolean;
    selectedGame: GameType;
  }): Promise<{ room: Room; player: Player }> {
    let code = '';
    const playerId = crypto.randomUUID();
    const sessionToken = generateSessionToken();
    const now = Date.now();
    const hostPlayer: Player = {
      id: playerId,
      sessionToken,
      socketId: params.socketId,
      name: params.playerName,
      avatar: params.avatar,
      color: PLAYER_COLORS[0],
      score: 0,
      connected: true,
      isHost: true,
      isSpectator: !params.hostIsPlayer,
      joinedAt: now,
      lastSeenAt: now,
      streak: 0,
      stats: {
        fastAnswers: 0,
        imposterWins: 0,
        drawWins: 0,
        correctGuesses: 0,
        bombWins: 0,
        bombWords: 0,
        bluffFools: 0,
        bluffTruths: 0,
      },
    };

    let room: Room | null = null;
    for (let attempts = 0; attempts < 20; attempts++) {
      const candidateCode = generateRoomCode();
      const candidate: Room = {
        code: candidateCode,
        hostPlayerId: playerId,
        phase: 'lobby',
        selectedGame: params.selectedGame,
        settings: {
          language: params.language,
          hostIsPlayer: params.hostIsPlayer,
          tournamentMode: false,
          maxPlayers: 8,
          triviaCategory: 'any',
          triviaDifficulty: 'any',
          triviaRounds: 6,
          triviaSeconds: 15,
          imposterDiscussSeconds: 90,
          imposterCount: 1,
          drawRoundsPerPlayer: 1,
          drawSeconds: 60,
          likelyRounds: 5,
          bluffRounds: 5,
          customWords: [],
        },
        players: [hostPlayer],
        gamesPlayed: 0,
        gameState: null,
        createdAt: now,
        updatedAt: now,
      };
      const reserved = await redisStore.setNx(
        `${ROOM_PREFIX}${candidateCode}`,
        JSON.stringify(candidate),
        config.roomTtlSeconds
      );
      if (reserved) {
        code = candidateCode;
        room = candidate;
        break;
      }
    }

    if (!room) {
      throw new Error('Could not allocate unique room code');
    }

    logger.info(
      { roomCode: code, hostPlayerId: playerId, language: params.language, hostIsPlayer: params.hostIsPlayer },
      'Room created'
    );
    return { room, player: hostPlayer };
  }

  async joinRoom(params: {
    roomCode: string;
    socketId: string;
    playerName: string;
    avatar: string;
    asSpectator?: boolean;
  }): Promise<{ room: Room; player: Player; error?: string } | { error: string }> {
    const room = await this.getRoom(params.roomCode);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND' };
    }

    if (room.players.length >= MAX_ROOM_MEMBERS) {
      return { error: 'ROOM_FULL' };
    }

    const activePlayers = room.players.filter((p) => !p.isSpectator);
    const shouldBeSpectator =
      Boolean(params.asSpectator) ||
      room.phase !== 'lobby' ||
      activePlayers.length >= room.settings.maxPlayers;
    const autoSpectator = !params.asSpectator && shouldBeSpectator;

    let finalName = params.playerName;
    const existingNames = new Set(room.players.map((p) => p.name.toLowerCase()));
    if (existingNames.has(finalName.toLowerCase())) {
      const base = finalName.slice(0, 15).trim() || 'Player';
      let suffix = 2;
      while (existingNames.has(`${base} ${suffix}`.toLowerCase())) suffix++;
      finalName = `${base} ${suffix}`;
    }

    const now = Date.now();
    const player: Player = {
      id: crypto.randomUUID(),
      sessionToken: generateSessionToken(),
      socketId: params.socketId,
      name: finalName,
      avatar: params.avatar,
      color: PLAYER_COLORS[room.players.length % PLAYER_COLORS.length],
      score: 0,
      connected: true,
      isHost: false,
      isSpectator: shouldBeSpectator,
      ...(autoSpectator ? { autoSpectator: true } : {}),
      joinedAt: now,
      lastSeenAt: now,
      streak: 0,
      stats: {
        fastAnswers: 0,
        imposterWins: 0,
        drawWins: 0,
        correctGuesses: 0,
        bombWins: 0,
        bombWords: 0,
        bluffFools: 0,
        bluffTruths: 0,
      },
    };

    room.players.push(player);
    await this.saveRoom(room);
    logger.info(
      { roomCode: room.code, playerId: player.id, isSpectator: player.isSpectator },
      'Player joined room'
    );
    return { room, player };
  }

  async verifyHostSession(roomCode: string, playerId?: string, sessionToken?: string): Promise<{ ok: boolean; status: number; error?: string }> {
    const room = await this.getRoom(roomCode);
    if (!room) {
      return { ok: false, status: 404, error: 'ROOM_NOT_FOUND' };
    }
    if (!playerId || !sessionToken) {
      return { ok: false, status: 401, error: 'UNAUTHORIZED' };
    }
    const actor = room.players.find((p) => p.id === playerId);
    if (!actor || actor.id !== room.hostPlayerId || !actor.sessionToken || !timingSafeEqualToken(sessionToken, actor.sessionToken)) {
      return { ok: false, status: 403, error: 'FORBIDDEN' };
    }
    return { ok: true, status: 200 };
  }

  async reconnectPlayer(
    roomCode: string,
    playerId: string,
    sessionToken: string,
    newSocketId: string
  ): Promise<{ room: Room; player: Player; previousSocketId: string } | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;

    const player = room.players.find((p) => p.id === playerId);
    if (!player) return null;

    if (!player.sessionToken || !timingSafeEqualToken(sessionToken, player.sessionToken)) {
      logger.warn({ roomCode: room.code, playerId }, 'Rejected reconnect attempt with invalid session token');
      return null;
    }

    const previousSocketId = player.socketId;
    player.socketId = newSocketId;
    player.connected = true;
    player.lastSeenAt = Date.now();
    await this.saveRoom(room);
    logger.info({ roomCode: room.code, playerId: player.id, isHost: player.isHost }, 'Player reconnected');
    return { room, player, previousSocketId };
  }

  /** Promote late-joining auto-spectators into active player seats on return to lobby. */
  promoteAutoSpectators(room: Room): void {
    let activeCount = room.players.filter((p) => !p.isSpectator).length;
    for (const p of room.players) {
      if (p.isSpectator && p.autoSpectator && p.connected && activeCount < room.settings.maxPlayers) {
        p.isSpectator = false;
        p.autoSpectator = false;
        if (p.isHost || p.id === room.hostPlayerId) {
          room.settings.hostIsPlayer = true;
        }
        activeCount += 1;
      }
    }
  }

  async markDisconnected(
    roomCode: string,
    socketId: string,
    playerId?: string
  ): Promise<{ room: Room; player: Player } | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;

    const matching = room.players.filter((p) =>
      playerId ? p.id === playerId && p.socketId === socketId : p.socketId === socketId
    );
    if (matching.length === 0) return null;

    const now = Date.now();
    for (const p of matching) {
      p.connected = false;
      p.lastSeenAt = now;
    }
    const primary = matching[0];
    await this.saveRoom(room);
    logger.info({ roomCode: room.code, playerId: primary.id }, 'Player disconnected (session preserved for reconnect)');
    return { room, player: primary };
  }

  async migrateHostIfDisconnected(roomCode: string, expectedHostId: string): Promise<Room | null> {
    const room = await this.getRoom(roomCode);
    if (!room || room.hostPlayerId !== expectedHostId) return null;
    const currentHost = room.players.find((p) => p.id === expectedHostId);
    if (!currentHost || currentHost.connected) return null;

    const nextHost =
      room.players.find((p) => p.connected && !p.isSpectator && p.id !== expectedHostId) ??
      room.players.find((p) => p.connected && p.id !== expectedHostId);
    if (!nextHost) return null;

    currentHost.isHost = false;
    nextHost.isHost = true;
    room.hostPlayerId = nextHost.id;
    room.settings.hostIsPlayer = !nextHost.isSpectator;
    await this.saveRoom(room);
    logger.info({ roomCode: room.code, oldHostId: expectedHostId, newHostId: nextHost.id }, 'Host migrated after disconnect grace period');
    return room;
  }

  async removePlayer(
    roomCode: string,
    playerId: string,
    socketId: string
  ): Promise<{ room: Room | null; deleted: boolean }> {
    const room = await this.getRoom(roomCode);
    if (!room) return { room: null, deleted: true };

    const target = room.players.find((p) => p.id === playerId);
    if (!target || target.socketId !== socketId) {
      return { room, deleted: false };
    }

    room.players = room.players.filter((p) => p.id !== playerId);

    if (room.players.length === 0) {
      await this.deleteRoom(room.code);
      logger.info({ roomCode: room.code }, 'Empty room deleted on leave');
      return { room: null, deleted: true };
    }

    if (room.hostPlayerId === playerId) {
      const nextHost =
        room.players.find((p) => p.connected && !p.isSpectator) ??
        room.players.find((p) => p.connected) ??
        room.players.find((p) => !p.isSpectator) ??
        room.players[0];
      nextHost.isHost = true;
      room.hostPlayerId = nextHost.id;
      room.settings.hostIsPlayer = !nextHost.isSpectator;
      logger.info({ roomCode: room.code, newHostId: nextHost.id }, 'Host migrated to next player');
    }

    await this.saveRoom(room);
    logger.info({ roomCode: room.code, playerId }, 'Player explicitly left room');
    return { room, deleted: false };
  }

  async kickPlayer(
    roomCode: string,
    actorId: string,
    actorSocketId: string,
    targetPlayerId: string
  ): Promise<{ room: Room | null; kickedSocketId: string | null }> {
    const room = await this.getRoom(roomCode);
    if (!room || room.hostPlayerId !== actorId) return { room: null, kickedSocketId: null };
    const host = room.players.find((p) => p.id === actorId);
    if (!host || host.socketId !== actorSocketId) return { room: null, kickedSocketId: null };
    if (targetPlayerId === actorId) return { room, kickedSocketId: null };

    const target = room.players.find((p) => p.id === targetPlayerId);
    if (!target) return { room, kickedSocketId: null };

    room.players = room.players.filter((p) => p.id !== targetPlayerId);
    await this.saveRoom(room);
    logger.info({ roomCode: room.code, targetPlayerId }, 'Player removed by host');
    return { room, kickedSocketId: target.socketId };
  }

  async updateSettings(
    roomCode: string,
    actorId: string,
    updates: Partial<{
      language: Language;
      selectedGame: GameType;
      tournamentMode: boolean;
      triviaCategory: TriviaCategory;
      triviaDifficulty: TriviaDifficulty;
      triviaRounds: number;
      triviaSeconds: number;
      imposterDiscussSeconds: number;
      imposterCount: 1 | 2;
      drawRoundsPerPlayer: number;
      drawSeconds: number;
      likelyRounds: number;
      bluffRounds: number;
      customWords: string[];
    }>
  ): Promise<Room | null> {
    const room = await this.getRoom(roomCode);
    if (!room || room.hostPlayerId !== actorId) return null;

    const languageChanged = Boolean(updates.language && updates.language !== room.settings.language);
    if (updates.language) room.settings.language = updates.language;
    if (updates.selectedGame) room.selectedGame = updates.selectedGame;
    if (typeof updates.tournamentMode === 'boolean') room.settings.tournamentMode = updates.tournamentMode;
    if (updates.triviaCategory) room.settings.triviaCategory = updates.triviaCategory;
    if (updates.triviaDifficulty) room.settings.triviaDifficulty = updates.triviaDifficulty;
    if (updates.triviaRounds) room.settings.triviaRounds = updates.triviaRounds;
    if (updates.triviaSeconds) room.settings.triviaSeconds = updates.triviaSeconds;
    if (updates.imposterDiscussSeconds) room.settings.imposterDiscussSeconds = updates.imposterDiscussSeconds;
    if (updates.imposterCount) room.settings.imposterCount = updates.imposterCount;
    if (updates.drawRoundsPerPlayer) room.settings.drawRoundsPerPlayer = updates.drawRoundsPerPlayer;
    if (updates.drawSeconds) room.settings.drawSeconds = updates.drawSeconds;
    if (updates.likelyRounds) room.settings.likelyRounds = updates.likelyRounds;
    if (updates.bluffRounds) room.settings.bluffRounds = updates.bluffRounds;
    if (Array.isArray(updates.customWords)) {
      room.settings.customWords = updates.customWords.slice(0, 60);
    } else if (languageChanged) {
      room.settings.customWords = [];
    }

    await this.saveRoom(room);
    return room;
  }

  /** Build a sanitized per-recipient view so secret info is never leaked. */
  toPublicRoomState(room: Room, viewerPlayerId: string, drawStrokesOverride?: DrawStroke[]): PublicRoomState {
    const viewer = room.players.find((p) => p.id === viewerPlayerId);
    const isHostViewer = room.hostPlayerId === viewerPlayerId;
    const hostTvMode = isHostViewer && !room.settings.hostIsPlayer && Boolean(viewer?.isSpectator);
    const isSpectatorViewer = Boolean(viewer?.isSpectator);

    let publicGame:
      | PublicTriviaState
      | PublicImposterState
      | PublicDrawState
      | PublicLikelyState
      | PublicDuelState
      | PublicC4State
      | PublicBombState
      | PublicBluffState
      | null = null;

    if (room.gameState) {
      if (room.gameState.type === 'trivia') {
        const gs = room.gameState;
        const myAns = gs.answers[viewerPlayerId];
        const roundPoints: Record<string, number> = {};
        if (gs.stage !== 'question') {
          for (const [pid, a] of Object.entries(gs.answers)) {
            roundPoints[pid] = a.points;
          }
        }
        publicGame = {
          type: 'trivia',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          category: gs.category,
          difficulty: gs.difficulty,
          dataSource: gs.dataSource,
          currentQuestion: gs.currentQuestion,
          correctIndex: gs.stage === 'question' ? null : gs.correctIndex,
          answeredPlayerIds: Object.keys(gs.answers),
          myAnswer: myAns
            ? { optionIndex: myAns.optionIndex, points: gs.stage === 'question' ? 0 : myAns.points }
            : null,
          roundPoints,
          roundEndsAt: gs.roundEndsAt,
          roundDurationMs: gs.roundDurationMs ?? 15_000,
        };
      } else if (room.gameState.type === 'imposter') {
        const gs = room.gameState;
        const imposterIds = gs.imposterIds?.length ? gs.imposterIds : [gs.imposterId];
        const isImposter = imposterIds.includes(viewerPlayerId);
        const showResults = gs.stage === 'results';
        const voteCounts: Record<string, number> = {};
        if (showResults) {
          for (const targetId of Object.values(gs.votes)) {
            voteCounts[targetId] = (voteCounts[targetId] ?? 0) + 1;
          }
        }
        publicGame = {
          type: 'imposter',
          stage: gs.stage,
          round: gs.round,
          category: gs.category,
          isImposter: hostTvMode || isSpectatorViewer ? false : isImposter,
          secretWord: showResults
            ? gs.secretWord
            : hostTvMode || isImposter || isSpectatorViewer
              ? null
              : gs.secretWord,
          imposterId: showResults ? gs.imposterId : null,
          imposterIds: showResults ? imposterIds : [],
          firstSpeakerId: gs.firstSpeakerId ?? null,
          votedPlayerIds: Object.keys(gs.votes),
          voteCounts,
          readyToVote: gs.readyToVote,
          endsAt: gs.endsAt,
          eliminatedId: gs.eliminatedId,
          imposterWon: gs.imposterWon,
          ...(gs.imposterForfeit ? { imposterForfeit: true } : {}),
        };
      } else if (room.gameState.type === 'draw') {
        const gs = room.gameState;
        const isDrawer = gs.currentDrawerId === viewerPlayerId;
        const showWord = isDrawer || gs.stage !== 'drawing';
        publicGame = {
          type: 'draw',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          currentDrawerId: gs.currentDrawerId,
          isDrawer,
          secretWord: showWord ? gs.secretWord : null,
          hint: gs.hint,
          category: gs.category,
          strokes: drawStrokesOverride ?? gs.strokes ?? [],
          guesses: gs.guesses.slice(-40),
          correctGuessers: gs.correctGuessers,
          endsAt: gs.endsAt,
          roundDurationMs: gs.roundDurationMs ?? 60_000,
        };
      } else if (room.gameState.type === 'likely') {
        const gs = room.gameState;
        const showResults = gs.stage !== 'vote';
        const voteCounts: Record<string, number> = {};
        if (showResults) {
          for (const targetId of Object.values(gs.votes)) {
            voteCounts[targetId] = (voteCounts[targetId] ?? 0) + 1;
          }
        }
        publicGame = {
          type: 'likely',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          prompt: gs.currentPrompt,
          votedPlayerIds: Object.keys(gs.votes),
          voteCounts,
          winnerIds: showResults ? gs.winnerIds : [],
          endsAt: gs.endsAt,
        };
      } else if (room.gameState.type === 'duel') {
        const gs = room.gameState;
        publicGame = {
          type: 'duel',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          endsAt: gs.endsAt ?? 0,
          roundDurationMs: gs.roundDurationMs ?? 4000,
          roundWinnerId: gs.roundWinnerId,
          results: gs.results,
        };
      } else if (room.gameState.type === 'c4') {
        const gs = room.gameState;
        publicGame = {
          type: 'c4',
          stage: gs.stage,
          board: gs.board,
          player1Id: gs.player1Id,
          player2Id: gs.player2Id,
          turnPlayerId: gs.turnPlayerId,
          winnerId: gs.winnerId,
          winLine: gs.winLine,
          isDraw: gs.isDraw,
        };
      } else if (room.gameState.type === 'bomb') {
        const gs = room.gameState;
        const total = Math.max(1, gs.fuseEndsAt - gs.fuseStartedAt);
        const remaining = Math.max(0, gs.fuseEndsAt - Date.now());
        const ratio = remaining / total;
        const fuseHeat: 'calm' | 'warm' | 'hot' =
          gs.stage === 'exploded' || ratio <= 0.3 ? 'hot' : ratio <= 0.62 ? 'warm' : 'calm';
        publicGame = {
          type: 'bomb',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          alivePlayerIds: gs.alivePlayerIds,
          currentHolderId: gs.currentHolderId,
          combo: gs.combo,
          usedWords: gs.usedWords.slice(-14),
          passCount: gs.passCount,
          fuseHeat,
          lastAcceptedAt: gs.lastAcceptedAt,
          lastWord: gs.lastWord,
          eliminatedPlayerId: gs.eliminatedPlayerId,
          winnerId: gs.winnerId,
          stageEndsAt: gs.stageEndsAt,
        };
      } else if (room.gameState.type === 'bluff') {
        const gs = room.gameState;
        const showReveal = gs.stage === 'reveal' || gs.stage === 'podium';
        publicGame = {
          type: 'bluff',
          stage: gs.stage,
          round: gs.round,
          totalRounds: gs.totalRounds,
          question: gs.currentQuestion,
          submittedPlayerIds: Object.keys(gs.submissions),
          mySubmission: gs.submissions[viewerPlayerId] ?? null,
          options:
            gs.stage === 'submit'
              ? []
              : gs.options.map((opt) => ({
                  id: opt.id,
                  text: opt.text,
                  isOwn: Boolean(viewerPlayerId && opt.authorIds.includes(viewerPlayerId)),
                  ...(showReveal
                    ? {
                        isTruth: opt.isTruth,
                        authorIds: opt.authorIds,
                        voterIds: Object.entries(gs.votes)
                          .filter(([, oid]) => oid === opt.id)
                          .map(([vid]) => vid),
                      }
                    : {}),
                })),
          votedPlayerIds: Object.keys(gs.votes),
          myVoteOptionId: gs.votes[viewerPlayerId] ?? null,
          truth: showReveal ? gs.truth : null,
          roundPoints: showReveal ? gs.roundPoints : {},
          endsAt: gs.endsAt,
        };
      }
    }

    const canSeeCustomWords = viewerPlayerId === room.hostPlayerId && room.phase === 'lobby';
    return {
      code: room.code,
      hostPlayerId: room.hostPlayerId,
      phase: room.phase,
      selectedGame: room.selectedGame,
      settings: {
        ...room.settings,
        customWords: canSeeCustomWords ? room.settings.customWords : [],
      },
      players: room.players.map(({ socketId: _ignoredSocket, sessionToken: _ignoredToken, ...rest }) => rest),
      gamesPlayed: room.gamesPlayed ?? 0,
      gameState: publicGame,
      serverTime: Date.now(),
    };
  }
}

export const roomManager = new RoomManager();
