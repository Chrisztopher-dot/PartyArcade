import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { config } from '../config.js';
import { BLUFF_PROMPTS, isBluffTruthMatch, normalizeBluffKey } from '../data/bluffPrompts.js';
import { pickRandomCombo, validateBombWord } from '../data/bombData.js';
import { MOST_LIKELY_PROMPTS } from '../data/likelyPrompts.js';
import { buildWordHint, pickNextRevealIndex } from '../data/wordLists.js';
import { logger } from '../logger.js';
import {
  calculateDrawGuessPoints,
  calculateTriviaPoints,
  createEmptyC4Board,
  dropC4Piece,
  findC4Winner,
  isC4Draw,
  isGuessMatch,
  resolveDuelElapsedMs,
  roomManager,
  tallyVotes,
} from '../roomManager.js';
import {
  BluffSubmitSchema,
  BluffVoteSchema,
  BombSubmitSchema,
  C4MoveSchema,
  CreateRoomSchema,
  DrawGuessSchema,
  DrawPreviewSchema,
  DrawStrokeSchema,
  DuelTapSchema,
  ImposterStartVotingSchema,
  ImposterVoteSchema,
  JoinRoomSchema,
  KickPlayerSchema,
  ReactionSchema,
  ReconnectRoomSchema,
  RoomActionSchema,
  StartGameSchema,
  TriviaAnswerSchema,
  UpdateSettingsSchema,
} from '../schemas.js';
import { getRemoteContentPack } from '../services/contentPackService.js';
import { pickFreshDrawWord, pickFreshImposterWord, pickFreshItems } from '../services/contentRotation.js';
import {
  clearRoomCustomPacks,
  clearRoomCustomTrivia,
  clearRoomCustomWords,
  getRoomCustomTrivia,
  getRoomCustomWords,
} from '../services/customPackService.js';
import { captureServerException } from '../services/sentry.js';
import { fetchTriviaQuestions } from '../services/triviaService.js';
import type {
  BluffGameState,
  BluffOption,
  BombGameState,
  C4GameState,
  DrawGameState,
  DuelGameState,
  ImposterGameState,
  LikelyGameState,
  Room,
  TriviaGameState,
} from '../types.js';
import { socketRateLimiter } from './rateLimiter.js';

const TRIVIA_REVEAL_MS = 4_000;
const IMPOSTER_REVEAL_MS = 5_000;
const IMPOSTER_VOTE_MS = 30_000;
const DRAW_REVEAL_MS = 5_000;
const LIKELY_VOTE_MS = 20_000;
const LIKELY_REVEAL_MS = 5_000;
const DUEL_REVEAL_MS = 3_800;
const DUEL_GO_WINDOW_MS = 4_000;
const BOMB_EXPLODE_REVEAL_MS = 2_800;
const BOMB_ROUND_END_MS = 3_500;
const BLUFF_SUBMIT_MS = 30_000;
const BLUFF_VOTE_MS = 25_000;
const BLUFF_REVEAL_MS = 6_000;
const HOST_MIGRATION_GRACE_MS = 45_000;
const MAX_BOMB_FUSE_LIFETIME_MS = 45_000;

/** Per-room async mutex queue to prevent read-modify-write races and concurrent double-advances. */
const roomLocks = new Map<string, Promise<void>>();

async function withRoomLock<T>(roomCode: string, fn: () => Promise<T>): Promise<T> {
  const key = roomCode.toUpperCase();
  const prev = roomLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => undefined).then(() => next);
  roomLocks.set(key, chained);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (roomLocks.get(key) === chained) {
      roomLocks.delete(key);
    }
  }
}

/** Clear all active timers cleanly during graceful server shutdown. */
export function clearAllTimers(): void {
  for (const t of roomTimers.values()) clearTimeout(t);
  roomTimers.clear();
  for (const list of drawHintTimers.values()) {
    for (const t of list) clearTimeout(t);
  }
  drawHintTimers.clear();
  for (const list of bombHeatTimers.values()) {
    for (const t of list) clearTimeout(t);
  }
  bombHeatTimers.clear();
  for (const t of hostMigrationTimers.values()) clearTimeout(t);
  hostMigrationTimers.clear();
}

/** Cryptographically secure Fisher-Yates shuffle. */
function cryptoShuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function randomBombFuseMs(round = 1): number {
  const min = Math.max(7_500, 10_500 - (round - 1) * 1_000);
  const spread = 11_000;
  return min + crypto.randomInt(0, spread);
}

function startNewBombFuse(gs: BombGameState, nextHolderId: string, lang: 'sv' | 'en'): void {
  const now = Date.now();
  const fuseMs = randomBombFuseMs(gs.round);
  gs.stage = 'playing';
  gs.currentHolderId = nextHolderId;
  gs.combo = pickRandomCombo(lang, gs.combo);
  gs.passCount = 0;
  gs.fuseStartedAt = now;
  gs.fuseEndsAt = now + fuseMs;
  gs.lastAcceptedAt = now;
  gs.eliminatedPlayerId = null;
  gs.stageEndsAt = 0;
}

async function explodeBombUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  clearBombHeatTimers(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bomb') return;
  const gs = room.gameState;
  if (gs.stage !== 'playing') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  const victimId = gs.currentHolderId;
  gs.eliminatedPlayerId = victimId;
  gs.alivePlayerIds = gs.alivePlayerIds.filter((id) => id !== victimId);
  gs.stage = 'exploded';

  // Award survival points to remaining alive players
  for (const id of gs.alivePlayerIds) {
    const survivor = room.players.find((p) => p.id === id);
    if (survivor) survivor.score += 100;
  }

  const isRoundOver = gs.alivePlayerIds.length <= 1;
  if (isRoundOver) {
    const winnerId = gs.alivePlayerIds[0] ?? null;
    gs.winnerId = winnerId;
    if (winnerId) {
      const winner = room.players.find((p) => p.id === winnerId);
      if (winner) {
        winner.score += 400;
        winner.stats.bombWins = (winner.stats.bombWins ?? 0) + 1;
      }
    }
    gs.stageEndsAt = Date.now() + BOMB_ROUND_END_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, BOMB_ROUND_END_MS, () =>
      withRoomLock(roomCode, () => advanceBombUnlocked(io, roomCode, 'exploded', roundSnap))
    );
  } else {
    gs.stageEndsAt = Date.now() + BOMB_EXPLODE_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, BOMB_EXPLODE_REVEAL_MS, () =>
      withRoomLock(roomCode, () => advanceBombUnlocked(io, roomCode, 'exploded', roundSnap))
    );
  }
}

async function advanceBombUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: BombGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bomb') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.stage === 'playing') {
    await explodeBombUnlocked(io, roomCode, gs.round);
    return;
  }

  // Prune any players who left during 'exploded' stage
  const currentActiveIds = new Set(getActiveContestants(room).map((p) => p.id));
  gs.alivePlayerIds = gs.alivePlayerIds.filter((id) => currentActiveIds.has(id));

  if (gs.alivePlayerIds.length <= 1) {
    const contestants = getActiveContestants(room);
    const connectedContestants = contestants.filter((p) => p.connected);
    const nextContestants = connectedContestants.length >= 2 ? connectedContestants : contestants;
    if (gs.round >= gs.totalRounds || nextContestants.length < 2) {
      gs.stage = 'podium';
      gs.stageEndsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      return;
    }
    // Next round — revive active contestants and reset usedWords
    gs.round += 1;
    gs.alivePlayerIds = nextContestants.map((p) => p.id);
    gs.usedWords = [];
    gs.winnerId = null;
    gs.lastWord = null;
    const firstHolder = gs.alivePlayerIds[crypto.randomInt(0, gs.alivePlayerIds.length)];
    startNewBombFuse(gs, firstHolder, room.settings.language);
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleBombHeatUpdates(io, roomCode, gs.fuseStartedAt, gs.fuseEndsAt);
    scheduleRoomTimer(roomCode, gs.fuseEndsAt - Date.now(), () =>
      withRoomLock(roomCode, () => explodeBombUnlocked(io, roomCode, roundSnap))
    );
    return;
  }

  // Continue current round with remaining alive players
  const holder = gs.alivePlayerIds[crypto.randomInt(0, gs.alivePlayerIds.length)];
  startNewBombFuse(gs, holder, room.settings.language);
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleBombHeatUpdates(io, roomCode, gs.fuseStartedAt, gs.fuseEndsAt);
  scheduleRoomTimer(roomCode, gs.fuseEndsAt - Date.now(), () =>
    withRoomLock(roomCode, () => explodeBombUnlocked(io, roomCode, roundSnap))
  );
}

async function openBluffVotingUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;
  if (gs.stage !== 'submit') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  const grouped = new Map<string, { text: string; authorIds: string[] }>();
  const normTruth = normalizeBluffKey(gs.truth);

  for (const [playerId, rawLie] of Object.entries(gs.submissions)) {
    const norm = normalizeBluffKey(rawLie);
    if (!norm || norm === normTruth) continue;
    const existing = grouped.get(norm);
    if (existing) {
      existing.authorIds.push(playerId);
    } else {
      grouped.set(norm, { text: rawLie, authorIds: [playerId] });
    }
  }

  // Opaque randomized IDs for ALL options including truth so voting payloads never leak the answer
  const options: BluffOption[] = [
    {
      id: `opt-${crypto.randomBytes(4).toString('hex')}`,
      text: gs.truth,
      isTruth: true,
      authorIds: [],
    },
    ...Array.from(grouped.values()).map((entry) => ({
      id: `opt-${crypto.randomBytes(4).toString('hex')}`,
      text: entry.text,
      isTruth: false,
      authorIds: entry.authorIds,
    })),
  ];

  gs.options = cryptoShuffle(options);
  gs.votes = {};
  gs.roundPoints = {};

  // Skip voting cleanly if nobody submitted a valid bluff (avoids pointless 25s 1-option vote)
  if (gs.options.length <= 1) {
    gs.stage = 'reveal';
    gs.endsAt = Date.now() + BLUFF_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, BLUFF_REVEAL_MS, () =>
      withRoomLock(roomCode, () => advanceBluffUnlocked(io, roomCode, 'reveal', roundSnap))
    );
    return;
  }

  gs.stage = 'vote';
  gs.endsAt = Date.now() + BLUFF_VOTE_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, BLUFF_VOTE_MS, () =>
    withRoomLock(roomCode, () => revealBluffRoundUnlocked(io, roomCode, roundSnap))
  );
}

async function revealBluffRoundUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;
  if (gs.stage !== 'vote') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  const points: Record<string, number> = {};
  for (const [voterId, optionId] of Object.entries(gs.votes)) {
    const opt = gs.options.find((o) => o.id === optionId);
    if (!opt) continue;
    if (opt.isTruth) {
      const voter = room.players.find((p) => p.id === voterId);
      if (voter) {
        voter.score += 300;
        voter.stats.correctGuesses += 1;
        voter.stats.bluffTruths = (voter.stats.bluffTruths ?? 0) + 1;
        points[voter.id] = (points[voter.id] ?? 0) + 300;
      }
    } else {
      for (const authorId of opt.authorIds) {
        if (authorId === voterId) continue;
        const author = room.players.find((p) => p.id === authorId);
        if (author) {
          author.score += 200;
          author.stats.bluffFools = (author.stats.bluffFools ?? 0) + 1;
          points[author.id] = (points[author.id] ?? 0) + 200;
        }
      }
    }
  }

  gs.roundPoints = points;
  gs.stage = 'reveal';
  gs.endsAt = Date.now() + BLUFF_REVEAL_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, BLUFF_REVEAL_MS, () =>
    withRoomLock(roomCode, () => advanceBluffUnlocked(io, roomCode, 'reveal', roundSnap))
  );
}

async function advanceBluffUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: BluffGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.stage === 'submit') {
    await openBluffVotingUnlocked(io, roomCode, gs.round);
    return;
  }
  if (gs.stage === 'vote') {
    await revealBluffRoundUnlocked(io, roomCode, gs.round);
    return;
  }

  if (gs.round >= gs.totalRounds) {
    gs.stage = 'podium';
    gs.endsAt = 0;
    room.phase = 'results';
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    return;
  }

  gs.round += 1;
  const nextPrompt = gs.prompts[gs.round - 1];
  gs.currentQuestion = nextPrompt.question;
  gs.truth = nextPrompt.truth;
  gs.submissions = {};
  gs.options = [];
  gs.votes = {};
  gs.roundPoints = {};
  gs.stage = 'submit';
  gs.endsAt = Date.now() + BLUFF_SUBMIT_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, BLUFF_SUBMIT_MS, () =>
    withRoomLock(roomCode, () => openBluffVotingUnlocked(io, roomCode, roundSnap))
  );
}

interface SocketMeta {
  roomCode?: string;
  playerId?: string;
}

const roomTimers = new Map<string, NodeJS.Timeout>();
const drawHintTimers = new Map<string, NodeJS.Timeout[]>();
const bombHeatTimers = new Map<string, NodeJS.Timeout[]>();
const hostMigrationTimers = new Map<string, NodeJS.Timeout>();

function clearRoomTimer(roomCode: string): void {
  const existing = roomTimers.get(roomCode);
  if (existing) {
    clearTimeout(existing);
    roomTimers.delete(roomCode);
  }
}

function clearDrawHintTimers(roomCode: string): void {
  const list = drawHintTimers.get(roomCode);
  if (list) {
    for (const t of list) clearTimeout(t);
    drawHintTimers.delete(roomCode);
  }
}

function clearBombHeatTimers(roomCode: string): void {
  const list = bombHeatTimers.get(roomCode);
  if (list) {
    for (const t of list) clearTimeout(t);
    bombHeatTimers.delete(roomCode);
  }
}

/**
 * Emit qualitative bomb fuseHeat updates ('warm' / 'hot') without ever exposing
 * exact explosion timestamps to clients.
 */
function scheduleBombHeatUpdates(io: Server, roomCode: string, fuseStartedAt: number, fuseEndsAt: number): void {
  clearBombHeatTimers(roomCode);
  const now = Date.now();
  const total = Math.max(1, fuseEndsAt - fuseStartedAt);
  const thresholds = [fuseStartedAt + Math.round(total * 0.38), fuseStartedAt + Math.round(total * 0.7)];
  const timers: NodeJS.Timeout[] = [];
  for (const targetAt of thresholds) {
    const delay = targetAt - now;
    if (delay <= 80 || targetAt >= fuseEndsAt - 150) continue;
    const t = setTimeout(() => {
      void (async () => {
        const room = await roomManager.getRoom(roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'bomb' || room.gameState.stage !== 'playing') return;
        await emitRoomState(io, room);
      })().catch((err) => logger.error({ roomCode, err }, 'Bomb heat timer failed'));
    }, delay);
    timers.push(t);
  }
  bombHeatTimers.set(roomCode, timers);
}

function clearHostMigrationTimer(roomCode: string): void {
  const existing = hostMigrationTimers.get(roomCode);
  if (existing) {
    clearTimeout(existing);
    hostMigrationTimers.delete(roomCode);
  }
}

function scheduleRoomTimer(roomCode: string, ms: number, fn: () => Promise<void>): void {
  clearRoomTimer(roomCode);
  const timer = setTimeout(() => {
    roomTimers.delete(roomCode);
    fn().catch((err) => logger.error({ roomCode, err }, 'Room timer callback failed'));
  }, ms);
  roomTimers.set(roomCode, timer);
}

/** Broadcast personalized room state to every connected member in the room. */
async function emitRoomState(io: Server, room: Room): Promise<void> {
  const strokes = room.gameState?.type === 'draw' ? await roomManager.getDrawStrokes(room.code) : undefined;
  for (const player of room.players) {
    if (!player.connected) continue;
    io.to(player.socketId).emit('room:state', roomManager.toPublicRoomState(room, player.id, strokes));
  }
}

function getActiveContestants(room: Room) {
  return room.players.filter((p) => !p.isSpectator);
}

async function pickWordWithCustom(
  room: Room,
  kind: 'imposter' | 'draw',
  fallbackFn: () => Promise<{ category: string; word: string }>
): Promise<{ category: string; word: string }> {
  const roomCustom = room.settings.customWords.length > 0 ? room.settings.customWords : await getRoomCustomWords(room.code, kind);
  if (roomCustom.length > 0) {
    const { items } = await pickFreshItems({
      scopeKey: `seen:custom:${kind}:${room.code}`,
      pool: roomCustom,
      getId: (w) => w.toLowerCase(),
      amount: 1,
    });
    if (items[0]) {
      return {
        category: room.settings.language === 'sv' ? 'Eget paket' : 'Custom Pack',
        word: items[0],
      };
    }
  }
  return fallbackFn();
}

function scheduleDrawHints(io: Server, roomCode: string, roundDurationMs: number, expectedRound: number): void {
  clearDrawHintTimers(roomCode);
  const timers: NodeJS.Timeout[] = [];
  const revealAtMs = [Math.round(roundDurationMs * 0.5), Math.round(roundDurationMs * 0.75)];
  for (const delay of revealAtMs) {
    const t = setTimeout(() => {
      void withRoomLock(roomCode, async () => {
        const room = await roomManager.getRoom(roomCode);
        if (
          !room ||
          !room.gameState ||
          room.gameState.type !== 'draw' ||
          room.gameState.stage !== 'drawing' ||
          room.gameState.round !== expectedRound
        ) {
          return;
        }
        const gs = room.gameState;
        const nextIdx = pickNextRevealIndex(gs.secretWord, gs.revealedIndices ?? []);
        if (nextIdx === null) return;
        gs.revealedIndices = [...(gs.revealedIndices ?? []), nextIdx];
        gs.hint = buildWordHint(gs.secretWord, gs.revealedIndices);
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
      }).catch((err) => logger.error({ roomCode, err }, 'Draw hint timer failed'));
    }, delay);
    timers.push(t);
  }
  drawHintTimers.set(roomCode, timers);
}

async function advanceTriviaUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: TriviaGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'trivia') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.stage === 'question') {
    // Apply pending round scores/streaks on reveal so live room:state never leaks answers early
    const durationMs = gs.roundDurationMs ?? 15_000;
    for (const [playerId, ans] of Object.entries(gs.answers)) {
      const player = room.players.find((p) => p.id === playerId);
      if (!player) continue;
      if (ans.optionIndex === gs.correctIndex && ans.points > 0) {
        player.score += ans.points;
        player.streak += 1;
        const remainingAtAnswer = Math.max(0, gs.roundEndsAt - ans.answeredAt);
        if (remainingAtAnswer > durationMs * 0.7) {
          player.stats.fastAnswers += 1;
        }
      } else {
        player.streak = 0;
      }
    }
    gs.stage = 'reveal';
    gs.roundEndsAt = Date.now() + TRIVIA_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, TRIVIA_REVEAL_MS, () =>
      withRoomLock(roomCode, () => advanceTriviaUnlocked(io, roomCode, 'reveal', roundSnap))
    );
    return;
  }

  if (gs.stage === 'reveal') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      room.phase = 'results';
      gs.currentQuestion = null;
      gs.correctIndex = null;
      gs.roundEndsAt = 0;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      logger.info({ roomCode }, 'Trivia game finished');
      return;
    }

    gs.round += 1;
    const nextQ = gs.questions[gs.round - 1];
    gs.stage = 'question';
    gs.currentQuestion = {
      id: nextQ.id,
      category: nextQ.category,
      difficulty: nextQ.difficulty,
      question: nextQ.question,
      options: nextQ.options,
      source: nextQ.source,
    };
    gs.correctIndex = nextQ.correctIndex;
    gs.answers = {};
    gs.roundStartedAt = Date.now();
    gs.roundEndsAt = gs.roundStartedAt + gs.roundDurationMs;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, gs.roundDurationMs, () =>
      withRoomLock(roomCode, () => advanceTriviaUnlocked(io, roomCode, 'question', roundSnap))
    );
  }
}

async function advanceImposterUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: ImposterGameState['stage']
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;

  if (gs.stage === 'reveal') {
    const discussMs = (room.settings.imposterDiscussSeconds ?? 90) * 1000;
    gs.stage = 'discuss';
    gs.endsAt = Date.now() + discussMs;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, discussMs, () =>
      withRoomLock(roomCode, () => advanceImposterUnlocked(io, roomCode, 'discuss'))
    );
    return;
  }

  if (gs.stage === 'discuss') {
    gs.stage = 'vote';
    gs.endsAt = Date.now() + IMPOSTER_VOTE_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, IMPOSTER_VOTE_MS, () =>
      withRoomLock(roomCode, () => finalizeImposterVoteUnlocked(io, roomCode))
    );
    return;
  }

  if (gs.stage === 'vote') {
    await finalizeImposterVoteUnlocked(io, roomCode);
  }
}

async function finalizeImposterVoteUnlocked(io: Server, roomCode: string, crewForfeitWin = false): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;
  if (gs.stage === 'results') return;

  // Prune any votes targeting players who already left/were kicked
  const activeIds = new Set(getActiveContestants(room).map((p) => p.id));
  const validVotes: Record<string, string> = {};
  for (const [voterId, targetId] of Object.entries(gs.votes)) {
    if (activeIds.has(targetId)) {
      validVotes[voterId] = targetId;
    }
  }
  gs.votes = validVotes;

  const { topId: eliminatedId } = tallyVotes(gs.votes);
  const imposterIds = gs.imposterIds?.length ? gs.imposterIds : [gs.imposterId];

  const imposterWon = crewForfeitWin ? false : !eliminatedId || !imposterIds.includes(eliminatedId);
  gs.eliminatedId = crewForfeitWin ? null : eliminatedId;
  gs.imposterForfeit = crewForfeitWin ? true : false;
  gs.imposterWon = imposterWon;
  gs.wordRevealed = true;
  gs.stage = 'results';
  gs.endsAt = 0;
  room.phase = 'results';

  const contestants = getActiveContestants(room);
  for (const p of contestants) {
    if (imposterIds.includes(p.id)) {
      if (imposterWon) {
        p.score += 700;
        p.stats.imposterWins += 1;
      }
    } else if (!imposterWon) {
      p.score += eliminatedId && gs.votes[p.id] === eliminatedId ? 450 : 250;
      p.stats.imposterWins += 1;
    }
  }

  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  logger.info({ roomCode, imposterWon, eliminatedId, imposterCount: imposterIds.length }, 'Imposter round finalized');
}

async function advanceDrawUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: DrawGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  clearDrawHintTimers(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'draw') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.stage === 'drawing') {
    gs.stage = 'roundEnd';
    gs.endsAt = Date.now() + DRAW_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, DRAW_REVEAL_MS, () =>
      withRoomLock(roomCode, () => advanceDrawUnlocked(io, roomCode, 'roundEnd', roundSnap))
    );
    return;
  }

  if (gs.stage === 'roundEnd') {
    const activeIds = getActiveContestants(room).map((p) => p.id);
    if (gs.round >= gs.totalRounds || activeIds.length < 2) {
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      logger.info({ roomCode }, 'Draw & Guess game finished');
      return;
    }

    gs.round += 1;
    const validOrder = gs.drawerOrder.filter((id) => activeIds.includes(id));
    const order = validOrder.length > 0 ? validOrder : activeIds;
    gs.drawerOrder = order;
    const nextIdx = (gs.nextDrawerIdx ?? 1) % order.length;
    const nextDrawerId = order[nextIdx];
    gs.nextDrawerIdx = (nextIdx + 1) % order.length;

    const remotePack = await getRemoteContentPack();
    const pick = await pickWordWithCustom(room, 'draw', () =>
      pickFreshDrawWord(roomCode, room.settings.language, remotePack.drawWords[room.settings.language])
    );

    const drawMs = (room.settings.drawSeconds ?? 60) * 1000;
    gs.stage = 'drawing';
    gs.currentDrawerId = nextDrawerId;
    gs.secretWord = pick.word;
    gs.revealedIndices = [];
    gs.hint = buildWordHint(pick.word, []);
    gs.category = pick.category;
    gs.strokes = [];
    gs.guesses = [];
    gs.correctGuessers = [];
    gs.roundStartedAt = Date.now();
    gs.roundDurationMs = drawMs;
    gs.endsAt = gs.roundStartedAt + drawMs;

    await roomManager.clearDrawStrokes(roomCode);
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleDrawHints(io, roomCode, drawMs, roundSnap);
    scheduleRoomTimer(roomCode, drawMs, () =>
      withRoomLock(roomCode, () => advanceDrawUnlocked(io, roomCode, 'drawing', roundSnap))
    );
  }
}

async function finalizeLikelyVoteUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;
  if (gs.stage !== 'vote') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  // Prune votes targeting players who left or were kicked
  const activeIds = new Set(getActiveContestants(room).map((p) => p.id));
  const validVotes: Record<string, string> = {};
  for (const [voterId, targetId] of Object.entries(gs.votes)) {
    if (activeIds.has(targetId)) {
      validVotes[voterId] = targetId;
    }
  }
  gs.votes = validVotes;

  const { winnerIds: winners } = tallyVotes(gs.votes);

  for (const p of getActiveContestants(room)) {
    if (winners.includes(p.id)) {
      p.score += 300;
    } else if (gs.votes[p.id] && winners.includes(gs.votes[p.id])) {
      p.score += 100;
    }
  }

  gs.winnerIds = winners;
  gs.stage = 'reveal';
  gs.endsAt = Date.now() + LIKELY_REVEAL_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, LIKELY_REVEAL_MS, () =>
    withRoomLock(roomCode, () => advanceLikelyUnlocked(io, roomCode, 'reveal', roundSnap))
  );
}

async function advanceLikelyUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: LikelyGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.stage === 'vote') {
    await finalizeLikelyVoteUnlocked(io, roomCode, gs.round);
    return;
  }

  if (gs.stage === 'reveal') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      return;
    }

    gs.round += 1;
    gs.stage = 'vote';
    gs.currentPrompt = gs.prompts[gs.round - 1];
    gs.votes = {};
    gs.winnerIds = [];
    gs.endsAt = Date.now() + LIKELY_VOTE_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, LIKELY_VOTE_MS, () =>
      withRoomLock(roomCode, () => finalizeLikelyVoteUnlocked(io, roomCode, roundSnap))
    );
  }
}

async function triggerDuelGoUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'wait') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  const connected = getActiveContestants(room).filter((p) => p.connected);
  if (connected.length > 0 && connected.every((p) => gs.results[p.id])) {
    gs.stage = 'reveal';
    gs.endsAt = Date.now() + DUEL_REVEAL_MS;
    gs.roundDurationMs = DUEL_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    const roundSnap = gs.round;
    scheduleRoomTimer(roomCode, DUEL_REVEAL_MS, () =>
      withRoomLock(roomCode, () => advanceDuelUnlocked(io, roomCode, 'reveal', roundSnap))
    );
    return;
  }

  const now = Date.now();
  gs.stage = 'go';
  gs.goAt = now;
  gs.roundDurationMs = DUEL_GO_WINDOW_MS;
  gs.endsAt = now + DUEL_GO_WINDOW_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, DUEL_GO_WINDOW_MS, () =>
    withRoomLock(roomCode, () => finishDuelRoundUnlocked(io, roomCode, roundSnap))
  );
}

async function finishDuelRoundUnlocked(io: Server, roomCode: string, expectedRound?: number): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'go') return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  // Rank valid taps by ascending latency-adjusted ms so faster players always beat slower ones
  const validTaps = Object.entries(gs.results)
    .filter(([, r]) => !r.falseStart && typeof r.ms === 'number')
    .sort(([, a], [, b]) => (a.ms ?? Infinity) - (b.ms ?? Infinity));

  gs.roundWinnerId = validTaps[0]?.[0] ?? null;
  validTaps.forEach(([playerId, entry], rankIdx) => {
    const ms = entry.ms ?? 0;
    const points = Math.max(200, Math.round(700 - rankIdx * 150 - Math.min(300, ms / 4)));
    entry.points = points;
    const player = room.players.find((p) => p.id === playerId);
    if (player) {
      player.score += points;
      if (rankIdx === 0 && ms < 350) {
        player.stats.fastAnswers += 1;
      }
    }
  });

  gs.stage = 'reveal';
  gs.endsAt = Date.now() + DUEL_REVEAL_MS;
  gs.roundDurationMs = DUEL_REVEAL_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, DUEL_REVEAL_MS, () =>
    withRoomLock(roomCode, () => advanceDuelUnlocked(io, roomCode, 'reveal', roundSnap))
  );
}

async function advanceDuelUnlocked(
  io: Server,
  roomCode: string,
  expectedStage?: DuelGameState['stage'],
  expectedRound?: number
): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (expectedStage && gs.stage !== expectedStage) return;
  if (expectedRound !== undefined && gs.round !== expectedRound) return;

  if (gs.round >= gs.totalRounds) {
    gs.stage = 'podium';
    gs.endsAt = 0;
    room.phase = 'results';
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    return;
  }

  gs.round += 1;
  gs.stage = 'wait';
  gs.goAt = 0;
  gs.endsAt = 0;
  gs.roundWinnerId = null;
  gs.results = {};
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  const delayMs = 2000 + crypto.randomInt(0, 3000);
  const roundSnap = gs.round;
  scheduleRoomTimer(roomCode, delayMs, () =>
    withRoomLock(roomCode, () => triggerDuelGoUnlocked(io, roomCode, roundSnap))
  );
}

/** Check if active game can/should advance after a player leaves or is kicked. */
async function maybeAdvanceAfterRemovalUnlocked(
  io: Server,
  roomCode: string,
  removedPlayerId: string
): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState) return;
  const activeContestants = getActiveContestants(room);
  const connected = activeContestants.filter((p) => p.connected);
  if (connected.length === 0) return;

  const gs = room.gameState;
  if (gs.type === 'trivia' && gs.stage === 'question') {
    if (connected.every((p) => gs.answers[p.id])) await advanceTriviaUnlocked(io, roomCode, 'question', gs.round);
  } else if (gs.type === 'imposter' && gs.stage !== 'results') {
    const imposterIds = gs.imposterIds?.length ? gs.imposterIds : [gs.imposterId];
    const remainingImposters = imposterIds.filter((id) => activeContestants.some((p) => p.id === id));
    if (remainingImposters.length === 0) {
      await finalizeImposterVoteUnlocked(io, roomCode, true);
      return;
    }
    if (gs.stage === 'vote' && connected.every((p) => gs.votes[p.id])) {
      await finalizeImposterVoteUnlocked(io, roomCode);
    } else if (
      gs.stage === 'discuss' &&
      gs.readyToVote.filter((id) => connected.some((p) => p.id === id)).length >= Math.ceil(connected.length / 2)
    ) {
      await advanceImposterUnlocked(io, roomCode, 'discuss');
    }
  } else if (gs.type === 'likely' && gs.stage === 'vote') {
    if (connected.every((p) => gs.votes[p.id])) await finalizeLikelyVoteUnlocked(io, roomCode, gs.round);
  } else if (gs.type === 'duel' && gs.stage === 'wait') {
    if (connected.every((p) => gs.results[p.id])) {
      clearRoomTimer(roomCode);
      gs.stage = 'reveal';
      gs.endsAt = Date.now() + DUEL_REVEAL_MS;
      gs.roundDurationMs = DUEL_REVEAL_MS;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      const roundSnap = gs.round;
      scheduleRoomTimer(roomCode, DUEL_REVEAL_MS, () =>
        withRoomLock(roomCode, () => advanceDuelUnlocked(io, roomCode, 'reveal', roundSnap))
      );
    }
  } else if (gs.type === 'duel' && gs.stage === 'go') {
    if (connected.every((p) => gs.results[p.id])) await finishDuelRoundUnlocked(io, roomCode, gs.round);
  } else if (gs.type === 'c4' && gs.stage === 'playing') {
    if (removedPlayerId === gs.player1Id || removedPlayerId === gs.player2Id) {
      const remainingWinnerId = removedPlayerId === gs.player1Id ? gs.player2Id : gs.player1Id;
      gs.winnerId = remainingWinnerId;
      gs.stage = 'podium';
      room.phase = 'results';
      const winnerPlayer = room.players.find((p) => p.id === remainingWinnerId);
      if (winnerPlayer) winnerPlayer.score += 500;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
    }
  } else if (gs.type === 'bomb' && (gs.stage === 'playing' || gs.stage === 'exploded')) {
    const prevAlive = gs.alivePlayerIds;
    const removedIdx = prevAlive.indexOf(removedPlayerId);
    const beforeLen = prevAlive.length;
    gs.alivePlayerIds = prevAlive.filter((id) => id !== removedPlayerId);
    if (gs.stage === 'exploded') {
      if (gs.alivePlayerIds.length === 1 && !gs.winnerId) {
        const winnerId = gs.alivePlayerIds[0];
        gs.winnerId = winnerId;
        const winner = room.players.find((p) => p.id === winnerId);
        if (winner) {
          winner.score += 400;
          winner.stats.bombWins = (winner.stats.bombWins ?? 0) + 1;
        }
        gs.stageEndsAt = Date.now() + BOMB_ROUND_END_MS;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
        const roundSnap = gs.round;
        scheduleRoomTimer(roomCode, BOMB_ROUND_END_MS, () =>
          withRoomLock(roomCode, () => advanceBombUnlocked(io, roomCode, 'exploded', roundSnap))
        );
      } else if (gs.alivePlayerIds.length !== beforeLen) {
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
      }
      return;
    }
    if (gs.alivePlayerIds.length <= 1) {
      // Award the round to the last surviving player instead of blowing them up
      clearRoomTimer(roomCode);
      clearBombHeatTimers(roomCode);
      const winnerId = gs.alivePlayerIds[0] ?? null;
      gs.eliminatedPlayerId = removedPlayerId;
      gs.winnerId = winnerId;
      gs.stage = 'exploded';
      if (winnerId) {
        const winner = room.players.find((p) => p.id === winnerId);
        if (winner) {
          winner.score += 400;
          winner.stats.bombWins = (winner.stats.bombWins ?? 0) + 1;
        }
      }
      gs.stageEndsAt = Date.now() + BOMB_ROUND_END_MS;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      const roundSnap = gs.round;
      scheduleRoomTimer(roomCode, BOMB_ROUND_END_MS, () =>
        withRoomLock(roomCode, () => advanceBombUnlocked(io, roomCode, 'exploded', roundSnap))
      );
    } else if (gs.currentHolderId === removedPlayerId || gs.alivePlayerIds.length !== beforeLen) {
      if (gs.currentHolderId === removedPlayerId) {
        // Keep circular turn order and grant a fair grace window to the newly assigned holder
        const nextIdx = removedIdx >= 0 ? removedIdx % gs.alivePlayerIds.length : 0;
        gs.currentHolderId = gs.alivePlayerIds[nextIdx];
        const now = Date.now();
        const remaining = gs.fuseEndsAt - now;
        const graceMs = Math.max(remaining, 2_500);
        gs.fuseEndsAt = now + graceMs;
        const roundSnap = gs.round;
        scheduleBombHeatUpdates(io, roomCode, gs.fuseStartedAt, gs.fuseEndsAt);
        scheduleRoomTimer(roomCode, graceMs, () =>
          withRoomLock(roomCode, () => explodeBombUnlocked(io, roomCode, roundSnap))
        );
      }
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
    }
  } else if (gs.type === 'bluff' && gs.stage === 'submit') {
    if (connected.every((p) => gs.submissions[p.id])) await openBluffVotingUnlocked(io, roomCode, gs.round);
  } else if (gs.type === 'bluff' && gs.stage === 'vote') {
    if (connected.every((p) => gs.votes[p.id])) await revealBluffRoundUnlocked(io, roomCode, gs.round);
  } else if (gs.type === 'draw' && gs.stage === 'drawing') {
    // Keep drawer pointer accurate when a player leaves from drawerOrder
    const removedIdx = gs.drawerOrder.indexOf(removedPlayerId);
    if (removedIdx !== -1) {
      gs.drawerOrder = gs.drawerOrder.filter((id) => id !== removedPlayerId);
      if (typeof gs.nextDrawerIdx === 'number' && removedIdx < gs.nextDrawerIdx) {
        gs.nextDrawerIdx = Math.max(0, gs.nextDrawerIdx - 1);
      }
      await roomManager.saveRoom(room);
    }
    if (activeContestants.length < 2) {
      clearRoomTimer(roomCode);
      clearDrawHintTimers(roomCode);
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      return;
    }
    if (gs.currentDrawerId === removedPlayerId) {
      await advanceDrawUnlocked(io, roomCode, 'drawing', gs.round);
      return;
    }
    const eligible = connected.filter((p) => p.id !== gs.currentDrawerId);
    if (eligible.length > 0 && eligible.every((p) => gs.correctGuessers.includes(p.id))) {
      await advanceDrawUnlocked(io, roomCode, 'drawing', gs.round);
    }
  }
}

const MAX_ACTIVE_ROOMS = 500;
const MAX_DRAW_FILLS_PER_ROUND = 15;
const connectionsByIp = new Map<string, number>();

function getSocketClientIp(socket: Socket): string {
  const hops = config.trustProxyHops;
  const xff = socket.handshake.headers['x-forwarded-for'];
  if (hops > 0 && typeof xff === 'string' && xff.trim().length > 0) {
    const chain = xff
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (chain.length > 0) {
      const idx = Math.max(0, chain.length - hops);
      return chain[idx] || socket.handshake.address || 'unknown';
    }
  }
  return socket.handshake.address || 'unknown';
}

/** Reschedule active stage timers after all players temporarily disconnected and someone reconnects. */
function rescheduleActiveTimers(io: Server, room: Room): void {
  const gs = room.gameState;
  if (!gs || room.phase !== 'playing') return;
  if (roomTimers.has(room.code)) return;

  const code = room.code;
  const now = Date.now();
  const clampDelay = (targetAt: number) => Math.max(150, targetAt - now);

  if (gs.type === 'trivia') {
    const roundSnap = gs.round;
    if (gs.stage === 'question' || gs.stage === 'reveal') {
      const stageSnap = gs.stage;
      scheduleRoomTimer(code, clampDelay(gs.roundEndsAt), () =>
        withRoomLock(code, () => advanceTriviaUnlocked(io, code, stageSnap, roundSnap))
      );
    }
  } else if (gs.type === 'imposter') {
    if (gs.stage === 'reveal' || gs.stage === 'discuss' || gs.stage === 'vote') {
      const stageSnap = gs.stage;
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => advanceImposterUnlocked(io, code, stageSnap))
      );
    }
  } else if (gs.type === 'draw') {
    const roundSnap = gs.round;
    if (gs.stage === 'drawing') {
      const remaining = clampDelay(gs.endsAt);
      scheduleDrawHints(io, code, remaining, roundSnap);
      scheduleRoomTimer(code, remaining, () =>
        withRoomLock(code, () => advanceDrawUnlocked(io, code, 'drawing', roundSnap))
      );
    } else if (gs.stage === 'roundEnd') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => advanceDrawUnlocked(io, code, 'roundEnd', roundSnap))
      );
    }
  } else if (gs.type === 'likely') {
    const roundSnap = gs.round;
    if (gs.stage === 'vote') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => finalizeLikelyVoteUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'reveal') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => advanceLikelyUnlocked(io, code, 'reveal', roundSnap))
      );
    }
  } else if (gs.type === 'duel') {
    const roundSnap = gs.round;
    if (gs.stage === 'wait') {
      const delayMs = 2000 + crypto.randomInt(0, 3000);
      scheduleRoomTimer(code, delayMs, () =>
        withRoomLock(code, () => triggerDuelGoUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'go') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => finishDuelRoundUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'reveal') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => advanceDuelUnlocked(io, code, 'reveal', roundSnap))
      );
    }
  } else if (gs.type === 'bomb') {
    const roundSnap = gs.round;
    if (gs.stage === 'playing') {
      scheduleBombHeatUpdates(io, code, gs.fuseStartedAt, gs.fuseEndsAt);
      scheduleRoomTimer(code, clampDelay(gs.fuseEndsAt), () =>
        withRoomLock(code, () => explodeBombUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'exploded') {
      scheduleRoomTimer(code, clampDelay(gs.stageEndsAt), () =>
        withRoomLock(code, () => advanceBombUnlocked(io, code, 'exploded', roundSnap))
      );
    }
  } else if (gs.type === 'bluff') {
    const roundSnap = gs.round;
    if (gs.stage === 'submit') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => openBluffVotingUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'vote') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => revealBluffRoundUnlocked(io, code, roundSnap))
      );
    } else if (gs.stage === 'reveal') {
      scheduleRoomTimer(code, clampDelay(gs.endsAt), () =>
        withRoomLock(code, () => advanceBluffUnlocked(io, code, 'reveal', roundSnap))
      );
    }
  }
}

export function registerSocketHandlers(io: Server): void {
  io.on('connection', (socket: Socket) => {
    const clientIp = getSocketClientIp(socket);
    const maxPerIp = config.isProd ? 40 : 600;
    const currentIpConns = connectionsByIp.get(clientIp) ?? 0;
    if (currentIpConns >= maxPerIp) {
      logger.warn({ clientIp, currentIpConns }, 'Rejected WebSocket exceeding per-IP connection cap');
      socket.disconnect(true);
      return;
    }
    connectionsByIp.set(clientIp, currentIpConns + 1);

    const meta: SocketMeta = {};
    logger.debug({ socketId: socket.id }, 'Socket connected');

    const fail = (ack: unknown, error: string) => {
      if (typeof ack === 'function') ack({ ok: false, error });
    };

    /** Wrap every async socket handler in try/catch so no unhandled rejection can crash the server. */
    const safeOn = (
      event: string,
      handler: (...args: unknown[]) => Promise<void> | void
    ): void => {
      socket.on(event, (...args: unknown[]) => {
        Promise.resolve(handler(...args)).catch((err: unknown) => {
          logger.error({ event, socketId: socket.id, roomCode: meta.roomCode, err }, 'Unhandled socket handler error');
          void captureServerException(err, { source: 'socket', extra: { event } });
          const maybeAck = args[args.length - 1];
          if (typeof maybeAck === 'function') {
            maybeAck({ ok: false, error: 'INTERNAL_ERROR' });
          }
        });
      });
    };

    /** Detach socket cleanly from any prior room before creating/joining/reconnecting another room. */
    const detachPreviousRoom = async (nextRoomCode?: string): Promise<void> => {
      if (!meta.roomCode || !meta.playerId) return;
      if (nextRoomCode && meta.roomCode === nextRoomCode.toUpperCase()) {
        // Re-joining same room: still remove/leave prior seat to prevent duplicate socketId entries
      }
      const prevCode = meta.roomCode;
      const prevPlayerId = meta.playerId;
      meta.roomCode = undefined;
      meta.playerId = undefined;
      await socket.leave(prevCode);
      await withRoomLock(prevCode, async () => {
        const { room, deleted } = await roomManager.removePlayer(prevCode, prevPlayerId, socket.id);
        if (deleted) {
          clearRoomTimer(prevCode);
          clearDrawHintTimers(prevCode);
          clearBombHeatTimers(prevCode);
          clearHostMigrationTimer(prevCode);
        } else if (room) {
          await emitRoomState(io, room);
          await maybeAdvanceAfterRemovalUnlocked(io, room.code, prevPlayerId);
        }
      });
    };

    safeOn('room:create', async (payload, ack) => {
      const ipLimit = config.isProd ? 10 : 200;
      if (
        !(await socketRateLimiter.allowAsync(socket.id, 'room:create', 5, 10_000)) ||
        !(await socketRateLimiter.allowAsync(`ip:${clientIp}`, 'room:create', ipLimit, 60_000))
      ) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = CreateRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

      await detachPreviousRoom();

      const activeRooms = await roomManager.countActiveRooms();
      if (activeRooms >= MAX_ACTIVE_ROOMS) {
        return fail(ack, 'RATE_LIMITED');
      }

      const { room, player } = await roomManager.createRoom({
        socketId: socket.id,
        playerName: parsed.data.playerName,
        avatar: parsed.data.avatar ?? '🎮',
        language: parsed.data.language,
        hostIsPlayer: parsed.data.hostIsPlayer,
        selectedGame: parsed.data.selectedGame,
      });

      meta.roomCode = room.code;
      meta.playerId = player.id;
      await socket.join(room.code);

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          sessionToken: player.sessionToken,
          state: roomManager.toPublicRoomState(room, player.id),
        });
      }
      await emitRoomState(io, room);
    });

    safeOn('room:join', async (payload, ack) => {
      const ipLimit = config.isProd ? 40 : 600;
      if (
        !(await socketRateLimiter.allowAsync(socket.id, 'room:join', 8, 10_000)) ||
        !(await socketRateLimiter.allowAsync(`ip:${clientIp}`, 'room:join', ipLimit, 60_000))
      ) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = JoinRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

      await detachPreviousRoom(parsed.data.roomCode);

      await withRoomLock(parsed.data.roomCode, async () => {
        const result = await roomManager.joinRoom({
          roomCode: parsed.data.roomCode,
          socketId: socket.id,
          playerName: parsed.data.playerName,
          avatar: parsed.data.avatar ?? '👾',
          asSpectator: parsed.data.asSpectator,
        });

        if ('error' in result && !('room' in result)) {
          return fail(ack, result.error);
        }

        const { room, player } = result as { room: Room; player: NonNullable<Room['players'][number]> };
        meta.roomCode = room.code;
        meta.playerId = player.id;
        await socket.join(room.code);

        const strokes = room.gameState?.type === 'draw' ? await roomManager.getDrawStrokes(room.code) : undefined;
        if (typeof ack === 'function') {
          ack({
            ok: true,
            roomCode: room.code,
            playerId: player.id,
            sessionToken: player.sessionToken,
            isSpectator: player.isSpectator,
            state: roomManager.toPublicRoomState(room, player.id, strokes),
          });
        }
        await emitRoomState(io, room);
      });
    });

    safeOn('room:reconnect', async (payload, ack) => {
      const ipLimit = config.isProd ? 40 : 600;
      if (
        !(await socketRateLimiter.allowAsync(socket.id, 'room:reconnect', 6, 10_000)) ||
        !(await socketRateLimiter.allowAsync(`ip:${clientIp}`, 'room:reconnect', ipLimit, 60_000))
      ) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ReconnectRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, 'INVALID_PAYLOAD');

      if (meta.roomCode && (meta.roomCode !== parsed.data.roomCode || meta.playerId !== parsed.data.playerId)) {
        await detachPreviousRoom(parsed.data.roomCode);
      }

      await withRoomLock(parsed.data.roomCode, async () => {
        const result = await roomManager.reconnectPlayer(
          parsed.data.roomCode,
          parsed.data.playerId,
          parsed.data.sessionToken,
          socket.id
        );
        if (!result) return fail(ack, 'SESSION_EXPIRED');

        if (result.previousSocketId && result.previousSocketId !== socket.id) {
          io.in(result.previousSocketId).socketsLeave(result.room.code);
        }

        if (result.player.isHost) {
          clearHostMigrationTimer(result.room.code);
        }

        meta.roomCode = result.room.code;
        meta.playerId = result.player.id;
        await socket.join(result.room.code);

        // Resume timers that were cancelled when all participants briefly disconnected
        rescheduleActiveTimers(io, result.room);

        const strokes =
          result.room.gameState?.type === 'draw' ? await roomManager.getDrawStrokes(result.room.code) : undefined;
        if (typeof ack === 'function') {
          ack({
            ok: true,
            roomCode: result.room.code,
            playerId: result.player.id,
            state: roomManager.toPublicRoomState(result.room, result.player.id, strokes),
          });
        }
        await emitRoomState(io, result.room);
      });
    });

    safeOn('room:updateSettings', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:updateSettings', 15, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = UpdateSettingsSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const existing = await roomManager.getRoom(parsed.data.roomCode);
        const actor = existing?.players.find((p) => p.id === actorId);
        if (!existing || !actor || actor.socketId !== socket.id || existing.hostPlayerId !== actorId) {
          return fail(ack, 'FORBIDDEN');
        }
        if (existing.phase === 'playing') {
          return fail(ack, 'GAME_IN_PROGRESS');
        }

        const languageChanged = Boolean(parsed.data.language && parsed.data.language !== existing.settings.language);
        const room = await roomManager.updateSettings(parsed.data.roomCode, actorId, parsed.data);
        if (!room) return fail(ack, 'FORBIDDEN');

        if (languageChanged) {
          await clearRoomCustomPacks(room.code);
        } else {
          if (parsed.data.clearCustomTrivia) {
            await clearRoomCustomTrivia(room.code);
          }
          if (Array.isArray(parsed.data.customWords) && parsed.data.customWords.length === 0) {
            await clearRoomCustomWords(room.code);
          }
        }

        await emitRoomState(io, room);
        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    safeOn('room:returnToLobby', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:returnToLobby', 5, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        const actor = room?.players.find((p) => p.id === actorId);
        if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== actorId) {
          return fail(ack, 'FORBIDDEN');
        }

        clearRoomTimer(room.code);
        clearDrawHintTimers(room.code);
        clearBombHeatTimers(room.code);
        await roomManager.clearDrawStrokes(room.code);
        room.phase = 'lobby';
        room.gameState = null;
        roomManager.promoteAutoSpectators(room);
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    safeOn('room:startGame', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:startGame', 5, 10_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = StartGameSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        const actor = room?.players.find((p) => p.id === actorId);
        if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== actorId) {
          return fail(ack, 'FORBIDDEN');
        }

        const game = parsed.data.game ?? room.selectedGame;
        const allContestants = getActiveContestants(room);
        const connectedContestants = allContestants.filter((p) => p.connected);
        const minNeeded =
          game === 'imposter' ? 3 : game === 'trivia' || game === 'duel' ? 1 : 2;
        const contestants = connectedContestants.length >= minNeeded ? connectedContestants : allContestants;

        if ((game === 'trivia' || game === 'duel') && contestants.length < 1) return fail(ack, 'NEED_MORE_PLAYERS');
        if (game === 'imposter' && contestants.length < 3) return fail(ack, 'NEED_3_PLAYERS');
        if (
          (game === 'draw' || game === 'likely' || game === 'c4' || game === 'bomb' || game === 'bluff') &&
          contestants.length < 2
        ) {
          return fail(ack, 'NEED_2_PLAYERS');
        }

        clearRoomTimer(room.code);
        clearDrawHintTimers(room.code);
        clearBombHeatTimers(room.code);
        await roomManager.clearDrawStrokes(room.code);

        room.selectedGame = game;
        room.phase = 'playing';
        room.gamesPlayed = (room.gamesPlayed ?? 0) + 1;

        if (!room.settings.tournamentMode) {
          for (const p of allContestants) {
            p.score = 0;
            p.streak = 0;
            p.stats = {
              fastAnswers: 0,
              imposterWins: 0,
              drawWins: 0,
              correctGuesses: 0,
              bombWins: 0,
              bombWords: 0,
              bluffFools: 0,
              bluffTruths: 0,
            };
          }
        }

        if (game === 'trivia') {
          const customTrivia = await getRoomCustomTrivia(room.code);
          const triviaMs = (room.settings.triviaSeconds ?? 15) * 1000;
          let questions = customTrivia.slice(0, room.settings.triviaRounds);
          let source: 'local' | 'api' | 'cache' = questions[0]?.source ?? 'local';
          if (questions.length === 0) {
            const result = await fetchTriviaQuestions(
              room.settings.language,
              room.settings.triviaRounds,
              room.settings.triviaCategory,
              room.settings.triviaDifficulty,
              room.code
            );
            questions = result.questions;
            source = result.source;
          }
          const firstQ = questions[0];
          const now = Date.now();
          const gs: TriviaGameState = {
            type: 'trivia',
            stage: 'question',
            round: 1,
            totalRounds: questions.length,
            category: room.settings.triviaCategory,
            difficulty: room.settings.triviaDifficulty,
            dataSource: source,
            questions,
            currentQuestion: {
              id: firstQ.id,
              category: firstQ.category,
              difficulty: firstQ.difficulty,
              question: firstQ.question,
              options: firstQ.options,
              source: firstQ.source,
            },
            correctIndex: firstQ.correctIndex,
            answers: {},
            roundStartedAt: now,
            roundEndsAt: now + triviaMs,
            roundDurationMs: triviaMs,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleRoomTimer(room.code, triviaMs, () =>
            withRoomLock(room.code, () => advanceTriviaUnlocked(io, room.code, 'question', 1))
          );
          logger.info({ roomCode: room.code, game, source, rounds: gs.totalRounds }, 'Game started');
        } else if (game === 'imposter') {
          const remotePack = await getRemoteContentPack();
          const pick = await pickWordWithCustom(room, 'imposter', () =>
            pickFreshImposterWord(room.code, room.settings.language, remotePack.imposterWords[room.settings.language])
          );
          const desiredImposters = room.settings.imposterCount === 2 && contestants.length >= 5 ? 2 : 1;
          const poolIds = contestants.map((p) => p.id);
          const imposterIds: string[] = [];
          while (imposterIds.length < desiredImposters && poolIds.length > 0) {
            const idx = crypto.randomInt(0, poolIds.length);
            imposterIds.push(poolIds.splice(idx, 1)[0]);
          }
          const firstSpeaker = contestants[crypto.randomInt(0, contestants.length)];
          const now = Date.now();
          const gs: ImposterGameState = {
            type: 'imposter',
            stage: 'reveal',
            round: 1,
            category: pick.category,
            secretWord: pick.word,
            imposterId: imposterIds[0],
            imposterIds,
            firstSpeakerId: firstSpeaker?.id ?? null,
            votes: {},
            readyToVote: [],
            endsAt: now + IMPOSTER_REVEAL_MS,
            eliminatedId: null,
            imposterWon: null,
            wordRevealed: false,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleRoomTimer(room.code, IMPOSTER_REVEAL_MS, () =>
            withRoomLock(room.code, () => advanceImposterUnlocked(io, room.code, 'reveal'))
          );
          logger.info({ roomCode: room.code, game, category: pick.category, imposterCount: imposterIds.length }, 'Game started');
        } else if (game === 'draw') {
          const drawerOrder = contestants.map((p) => p.id);
          const totalRounds = Math.min(12, drawerOrder.length * room.settings.drawRoundsPerPlayer);
          const remotePack = await getRemoteContentPack();
          const pick = await pickWordWithCustom(room, 'draw', () =>
            pickFreshDrawWord(room.code, room.settings.language, remotePack.drawWords[room.settings.language])
          );
          const drawMs = (room.settings.drawSeconds ?? 60) * 1000;
          const now = Date.now();
          const gs: DrawGameState = {
            type: 'draw',
            stage: 'drawing',
            round: 1,
            totalRounds,
            drawerOrder,
            nextDrawerIdx: drawerOrder.length > 1 ? 1 : 0,
            currentDrawerId: drawerOrder[0],
            secretWord: pick.word,
            hint: buildWordHint(pick.word, []),
            revealedIndices: [],
            category: pick.category,
            strokes: [],
            guesses: [],
            correctGuessers: [],
            roundStartedAt: now,
            roundDurationMs: drawMs,
            endsAt: now + drawMs,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleDrawHints(io, room.code, drawMs, 1);
          scheduleRoomTimer(room.code, drawMs, () =>
            withRoomLock(room.code, () => advanceDrawUnlocked(io, room.code, 'drawing', 1))
          );
          logger.info({ roomCode: room.code, game, totalRounds }, 'Game started');
        } else if (game === 'likely') {
          const amount = Math.min(room.settings.likelyRounds ?? 5, MOST_LIKELY_PROMPTS[room.settings.language].length);
          const { items: prompts } = await pickFreshItems({
            scopeKey: `seen:likely:${room.code}:${room.settings.language}`,
            pool: MOST_LIKELY_PROMPTS[room.settings.language],
            getId: (p) => p,
            amount,
          });
          const gs: LikelyGameState = {
            type: 'likely',
            stage: 'vote',
            round: 1,
            totalRounds: prompts.length,
            prompts,
            currentPrompt: prompts[0],
            votes: {},
            winnerIds: [],
            endsAt: Date.now() + LIKELY_VOTE_MS,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleRoomTimer(room.code, LIKELY_VOTE_MS, () =>
            withRoomLock(room.code, () => finalizeLikelyVoteUnlocked(io, room.code, 1))
          );
          logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Game started');
        } else if (game === 'duel') {
          const gs: DuelGameState = {
            type: 'duel',
            stage: 'wait',
            round: 1,
            totalRounds: 5,
            goAt: 0,
            endsAt: 0,
            roundDurationMs: DUEL_GO_WINDOW_MS,
            roundWinnerId: null,
            results: {},
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          const delayMs = 2000 + crypto.randomInt(0, 3000);
          scheduleRoomTimer(room.code, delayMs, () =>
            withRoomLock(room.code, () => triggerDuelGoUnlocked(io, room.code, 1))
          );
          logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Game started');
        } else if (game === 'c4') {
          const [p1, p2] = contestants;
          const gs: C4GameState = {
            type: 'c4',
            stage: 'playing',
            board: createEmptyC4Board(),
            player1Id: p1.id,
            player2Id: p2.id,
            turnPlayerId: p1.id,
            winnerId: null,
            winLine: [],
            isDraw: false,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          logger.info({ roomCode: room.code, game, p1: p1.id, p2: p2.id }, 'Connect Four 1v1 started');
        } else if (game === 'bomb') {
          const aliveIds = contestants.map((p) => p.id);
          const firstHolder = aliveIds[crypto.randomInt(0, aliveIds.length)];
          const now = Date.now();
          const fuseMs = randomBombFuseMs(1);
          const gs: BombGameState = {
            type: 'bomb',
            stage: 'playing',
            round: 1,
            totalRounds: 2,
            alivePlayerIds: aliveIds,
            currentHolderId: firstHolder,
            combo: pickRandomCombo(room.settings.language),
            usedWords: [],
            passCount: 0,
            fuseStartedAt: now,
            fuseEndsAt: now + fuseMs,
            lastAcceptedAt: now,
            lastWord: null,
            eliminatedPlayerId: null,
            winnerId: null,
            stageEndsAt: 0,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleBombHeatUpdates(io, room.code, gs.fuseStartedAt, gs.fuseEndsAt);
          scheduleRoomTimer(room.code, fuseMs, () =>
            withRoomLock(room.code, () => explodeBombUnlocked(io, room.code, 1))
          );
          logger.info({ roomCode: room.code, game, players: aliveIds.length }, 'Ordbomb started');
        } else if (game === 'bluff') {
          const pool = BLUFF_PROMPTS[room.settings.language];
          const amount = Math.min(room.settings.bluffRounds ?? 5, pool.length);
          const { items: prompts } = await pickFreshItems({
            scopeKey: `seen:bluff:${room.code}:${room.settings.language}`,
            pool,
            getId: (p) => p.id,
            amount,
          });
          const first = prompts[0];
          const gs: BluffGameState = {
            type: 'bluff',
            stage: 'submit',
            round: 1,
            totalRounds: prompts.length,
            prompts,
            currentQuestion: first.question,
            truth: first.truth,
            submissions: {},
            options: [],
            votes: {},
            roundPoints: {},
            endsAt: Date.now() + BLUFF_SUBMIT_MS,
          };
          room.gameState = gs;
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
          scheduleRoomTimer(room.code, BLUFF_SUBMIT_MS, () =>
            withRoomLock(room.code, () => openBluffVotingUnlocked(io, room.code, 1))
          );
          logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Bluffa Rätt started');
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- ORDBOMB (HOT POTATO) ----------------
    safeOn('bomb:submit', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bomb:submit', 12, 3_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BombSubmitSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'bomb') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'playing') return fail(ack, 'ROUND_CLOSED');
        if (gs.currentHolderId !== actorId) return fail(ack, 'NOT_YOUR_TURN');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator || !gs.alivePlayerIds.includes(player.id)) {
          return fail(ack, 'SPECTATOR');
        }

        const check = validateBombWord(parsed.data.word, gs.combo, room.settings.language, gs.usedWords);
        if (!check.ok) {
          return fail(ack, check.reason);
        }

        const now = Date.now();
        const fastBonus = now - gs.lastAcceptedAt < 2_500 ? 15 : 0;
        const points = 35 + fastBonus;
        player.score += points;
        player.stats.bombWords = (player.stats.bombWords ?? 0) + 1;
        if (fastBonus > 0) player.stats.fastAnswers += 1;

        gs.usedWords.push(check.word);
        gs.passCount += 1;
        gs.lastAcceptedAt = now;
        gs.lastWord = { playerId: player.id, word: check.word, points, source: check.source };

        // Pass to next alive player in circular order
        const idx = gs.alivePlayerIds.indexOf(player.id);
        const nextHolderId = gs.alivePlayerIds[(idx + 1) % gs.alivePlayerIds.length];
        gs.currentHolderId = nextHolderId;
        gs.combo = pickRandomCombo(room.settings.language, gs.combo);

        // Speed boost with capped fuse lifetime while keeping next turn readable (>= 1.5s)
        const remaining = gs.fuseEndsAt - now;
        const elapsedFuse = now - gs.fuseStartedAt;
        const hardCapRemaining = Math.max(1_500, MAX_BOMB_FUSE_LIFETIME_MS - elapsedFuse);
        const graceFloor = Math.max(1_500, 2_200 - Math.max(0, gs.passCount - 4) * 150);
        const rawNext =
          remaining < graceFloor
            ? graceFloor + crypto.randomInt(0, 500)
            : Math.max(graceFloor, remaining - (gs.passCount >= 3 ? 350 : 0));
        const nextRemaining = Math.min(rawNext, hardCapRemaining);
        gs.fuseEndsAt = now + nextRemaining;

        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
        const roundSnap = gs.round;
        scheduleBombHeatUpdates(io, room.code, gs.fuseStartedAt, gs.fuseEndsAt);
        scheduleRoomTimer(room.code, nextRemaining, () =>
          withRoomLock(room.code, () => explodeBombUnlocked(io, room.code, roundSnap))
        );
        if (typeof ack === 'function') ack({ ok: true, points, word: check.word });
      });
    });

    // ---------------- BLUFFA RÄTT (FIBBAGE) ----------------
    safeOn('bluff:submit', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bluff:submit', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BluffSubmitSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'bluff') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'submit') return fail(ack, 'ROUND_CLOSED');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.submissions[player.id]) return fail(ack, 'ALREADY_ANSWERED');

        if (normalizeBluffKey(parsed.data.text).length === 0) {
          return fail(ack, 'INVALID_PAYLOAD');
        }
        if (isBluffTruthMatch(parsed.data.text, gs.truth)) {
          return fail(ack, 'MATCHES_TRUTH');
        }

        gs.submissions[player.id] = parsed.data.text;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connected = getActiveContestants(room).filter((p) => p.connected);
        if (connected.length > 0 && connected.every((p) => gs.submissions[p.id])) {
          await openBluffVotingUnlocked(io, room.code, gs.round);
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    safeOn('bluff:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bluff:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BluffVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'bluff') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.votes[player.id]) return fail(ack, 'ALREADY_ANSWERED');
        const option = gs.options.find((o) => o.id === parsed.data.optionId);
        if (!option) return fail(ack, 'INVALID_TARGET');
        if (option.authorIds.includes(player.id)) return fail(ack, 'CANT_VOTE_OWN');

        gs.votes[player.id] = option.id;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connected = getActiveContestants(room).filter((p) => p.connected);
        if (connected.length > 0 && connected.every((p) => gs.votes[p.id])) {
          await revealBluffRoundUnlocked(io, room.code, gs.round);
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- ONLINE 1v1 CONNECT FOUR ----------------
    safeOn('c4:move', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'c4:move', 8, 2_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = C4MoveSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'c4') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'playing') return fail(ack, 'ROUND_CLOSED');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'FORBIDDEN');
        if (gs.turnPlayerId !== actorId) return fail(ack, 'NOT_YOUR_TURN');

        const disc: 1 | 2 = actorId === gs.player1Id ? 1 : 2;
        const dropped = dropC4Piece(gs.board, parsed.data.col, disc);
        if (!dropped) return fail(ack, 'INVALID_MOVE');

        gs.board = dropped.board;
        const win = findC4Winner(gs.board);
        if (win) {
          gs.winnerId = win.winner === 1 ? gs.player1Id : gs.player2Id;
          gs.winLine = win.line;
          gs.stage = 'podium';
          room.phase = 'results';
          const winnerPlayer = room.players.find((p) => p.id === gs.winnerId);
          if (winnerPlayer) winnerPlayer.score += 500;
        } else if (isC4Draw(gs.board)) {
          gs.isDraw = true;
          gs.stage = 'podium';
          room.phase = 'results';
          for (const id of [gs.player1Id, gs.player2Id]) {
            const pl = room.players.find((p) => p.id === id);
            if (pl) pl.score += 200;
          }
        } else {
          gs.turnPlayerId = actorId === gs.player1Id ? gs.player2Id : gs.player1Id;
        }

        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- REACTION DUEL ----------------
    safeOn('duel:tap', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'duel:tap', 8, 2_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DuelTapSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'duel') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.results[player.id]) return fail(ack, 'ALREADY_ANSWERED');

        if (gs.stage === 'wait') {
          gs.results[player.id] = { falseStart: true, points: 0 };
          const connected = getActiveContestants(room).filter((p) => p.connected);
          if (connected.length > 0 && connected.every((p) => gs.results[p.id])) {
            clearRoomTimer(room.code);
            gs.stage = 'reveal';
            gs.endsAt = Date.now() + DUEL_REVEAL_MS;
            gs.roundDurationMs = DUEL_REVEAL_MS;
            await roomManager.saveRoom(room);
            await emitRoomState(io, room);
            const roundSnap = gs.round;
            scheduleRoomTimer(room.code, DUEL_REVEAL_MS, () =>
              withRoomLock(room.code, () => advanceDuelUnlocked(io, room.code, 'reveal', roundSnap))
            );
          } else {
            await roomManager.saveRoom(room);
            await emitRoomState(io, room);
          }
          if (typeof ack === 'function') ack({ ok: true, falseStart: true });
          return;
        }

        if (gs.stage === 'go') {
          const serverMs = Date.now() - gs.goAt;
          const ms = resolveDuelElapsedMs(serverMs, parsed.data.clientElapsedMs);
          // Rank & points are finalized in finishDuelRoundUnlocked by ascending latency-adjusted ms
          gs.results[player.id] = { falseStart: false, ms, points: 0 };
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);

          const connected = getActiveContestants(room).filter((p) => p.connected);
          if (connected.length > 0 && connected.every((p) => gs.results[p.id])) {
            await finishDuelRoundUnlocked(io, room.code, gs.round);
          }
          if (typeof ack === 'function') ack({ ok: true, ms });
          return;
        }

        return fail(ack, 'ROUND_CLOSED');
      });
    });

    // ---------------- MOST LIKELY TO ----------------
    safeOn('likely:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'likely:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'likely') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

        const voter = room.players.find((p) => p.id === actorId);
        if (!voter || voter.socketId !== socket.id || voter.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.votes[voter.id]) return fail(ack, 'ALREADY_ANSWERED');
        const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
        if (!targetExists) return fail(ack, 'INVALID_TARGET');

        gs.votes[voter.id] = parsed.data.targetPlayerId;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connected = getActiveContestants(room).filter((p) => p.connected);
        if (connected.length > 0 && connected.every((p) => gs.votes[p.id])) {
          await finalizeLikelyVoteUnlocked(io, room.code, gs.round);
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- TRIVIA ----------------
    safeOn('trivia:answer', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'trivia:answer', 4, 3000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = TriviaAnswerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'trivia') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'question') return fail(ack, 'ROUND_CLOSED');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.answers[player.id]) return fail(ack, 'ALREADY_ANSWERED');

        const now = Date.now();
        if (now > gs.roundEndsAt + 250) return fail(ack, 'ROUND_CLOSED');
        const remaining = Math.max(0, gs.roundEndsAt - now);
        const isCorrect = parsed.data.optionIndex === gs.correctIndex;
        const points = calculateTriviaPoints(isCorrect, remaining, gs.roundDurationMs ?? 15_000);

        gs.answers[player.id] = {
          optionIndex: parsed.data.optionIndex,
          answeredAt: now,
          points,
        };

        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
        if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.answers[p.id])) {
          await advanceTriviaUnlocked(io, room.code, 'question', gs.round);
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- IMPOSTER ----------------
    safeOn('imposter:startVoting', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'imposter:startVoting', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterStartVotingSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'discuss') return fail(ack, 'INVALID_STAGE');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id) return fail(ack, 'FORBIDDEN');
        const isHostActor = room.hostPlayerId === actorId;
        if (!isHostActor && player.isSpectator) return fail(ack, 'SPECTATOR');

        if (isHostActor && parsed.data.force !== false) {
          await advanceImposterUnlocked(io, room.code, 'discuss');
        } else {
          if (player.isSpectator) return fail(ack, 'SPECTATOR');
          if (!gs.readyToVote.includes(actorId)) {
            gs.readyToVote.push(actorId);
          }
          const contestants = getActiveContestants(room).filter((p) => p.connected);
          const validReadyCount = gs.readyToVote.filter((id) => contestants.some((p) => p.id === id)).length;
          if (contestants.length > 0 && validReadyCount >= Math.ceil(contestants.length / 2)) {
            await advanceImposterUnlocked(io, room.code, 'discuss');
          } else {
            await roomManager.saveRoom(room);
            await emitRoomState(io, room);
          }
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    safeOn('imposter:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'imposter:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

        const voter = room.players.find((p) => p.id === actorId);
        if (!voter || voter.socketId !== socket.id || voter.isSpectator) return fail(ack, 'SPECTATOR');
        if (gs.votes[voter.id]) return fail(ack, 'ALREADY_ANSWERED');

        const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
        if (!targetExists) return fail(ack, 'INVALID_TARGET');

        gs.votes[voter.id] = parsed.data.targetPlayerId;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
        if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.votes[p.id])) {
          await finalizeImposterVoteUnlocked(io, room.code);
        }

        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- DRAW & GUESS (Atomic Redis list + live preview) ----------------
    safeOn('draw:preview', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:preview', 60, 1000)) return;
      const parsed = DrawPreviewSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const drawer = room.players.find((p) => p.id === meta.playerId);
      if (!drawer || drawer.socketId !== socket.id) return;
      if (room.gameState.stage !== 'drawing' || room.gameState.currentDrawerId !== meta.playerId) return;

      socket.to(room.code).emit('draw:preview', {
        from: parsed.data.from,
        to: parsed.data.to,
        color: parsed.data.color,
        size: parsed.data.size,
        tool: parsed.data.tool,
      });
    });

    safeOn('draw:stroke', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:stroke', 45, 1000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DrawStrokeSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      // Mitigate synchronous main-thread floodFill DoS on viewer clients
      if (parsed.data.stroke.tool === 'fill') {
        if (!socketRateLimiter.allow(socket.id, 'draw:fill', 3, 3000)) {
          return fail(ack, 'RATE_LIMITED');
        }
      }

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'draw') return fail(ack, 'INVALID_STATE');
        const drawer = room.players.find((p) => p.id === actorId);
        if (!drawer || drawer.socketId !== socket.id) return fail(ack, 'FORBIDDEN');
        const gs = room.gameState;
        if (gs.stage !== 'drawing' || gs.currentDrawerId !== actorId) return fail(ack, 'ROUND_CLOSED');

        if (parsed.data.stroke.tool === 'fill') {
          const existingStrokes = await roomManager.getDrawStrokes(room.code);
          const fillCount = existingStrokes.filter((s) => s.tool === 'fill').length;
          if (fillCount >= MAX_DRAW_FILLS_PER_ROUND) return fail(ack, 'RATE_LIMITED');
        }

        // Append atomically to Redis list — zero read-modify-write race with guesses/clears/undo
        await roomManager.pushDrawStroke(room.code, parsed.data.stroke);
        socket.to(room.code).emit('draw:stroke', parsed.data.stroke);
        if (typeof ack === 'function') ack({ ok: true, strokeId: parsed.data.stroke.id });
      });
    });

    safeOn('draw:clear', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:clear', 5, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'draw') return;
        const drawer = room.players.find((p) => p.id === actorId);
        if (!drawer || drawer.socketId !== socket.id) return;
        const gs = room.gameState;
        if (gs.stage !== 'drawing' || gs.currentDrawerId !== actorId) return;

        await roomManager.clearDrawStrokes(room.code);
        io.to(room.code).emit('draw:clear');
      });
    });

    safeOn('draw:undo', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:undo', 12, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'draw') return;
        const drawer = room.players.find((p) => p.id === actorId);
        if (!drawer || drawer.socketId !== socket.id) return;
        const gs = room.gameState;
        if (gs.stage !== 'drawing' || gs.currentDrawerId !== actorId) return;

        const popped = await roomManager.popDrawStroke(room.code);
        if (!popped) return;
        // Lightweight delta event instead of rebroadcasting all strokes inside room:state
        io.to(room.code).emit('draw:undo', { strokeId: popped.id });
      });
    });

    safeOn('draw:guess', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'draw:guess', 6, 3000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DrawGuessSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'draw') return fail(ack, 'INVALID_STATE');
        const gs = room.gameState;
        if (gs.stage !== 'drawing') return fail(ack, 'ROUND_CLOSED');

        const player = room.players.find((p) => p.id === actorId);
        if (!player || player.socketId !== socket.id || player.isSpectator) return fail(ack, 'SPECTATOR');
        if (player.id === gs.currentDrawerId) return fail(ack, 'DRAWER_CANNOT_GUESS');
        if (gs.correctGuessers.includes(player.id)) return fail(ack, 'ALREADY_GUESSED');

        const isCorrect = isGuessMatch(parsed.data.text, gs.secretWord);

        const message = {
          id: crypto.randomUUID(),
          playerId: player.id,
          playerName: player.name,
          text: isCorrect ? '✓' : parsed.data.text,
          isCorrect,
          timestamp: Date.now(),
        };
        gs.guesses.push(message);

        if (isCorrect) {
          const remaining = Math.max(0, gs.endsAt - Date.now());
          const { guesserPoints, drawerPoints } = calculateDrawGuessPoints(
            gs.correctGuessers.length,
            remaining,
            gs.roundDurationMs ?? 60_000
          );
          gs.correctGuessers.push(player.id);
          player.score += guesserPoints;
          player.stats.correctGuesses += 1;

          const drawer = room.players.find((p) => p.id === gs.currentDrawerId);
          if (drawer) {
            drawer.score += drawerPoints;
            drawer.stats.drawWins += 1;
          }
        }

        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const eligible = getActiveContestants(room).filter(
          (p) => p.id !== gs.currentDrawerId && p.connected
        );
        if (eligible.length > 0 && eligible.every((p) => gs.correctGuessers.includes(p.id))) {
          await advanceDrawUnlocked(io, room.code, 'drawing', gs.round);
        }

        if (typeof ack === 'function') ack({ ok: true, isCorrect });
      });
    });

    // ---------------- REACTIONS (Players & Spectators) ----------------
    safeOn('reaction:send', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'reaction:send', 5, 2000)) return;
      const parsed = ReactionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.socketId !== socket.id) return;

      io.to(room.code).emit('reaction:new', {
        id: crypto.randomUUID(),
        emoji: parsed.data.emoji,
        playerName: player.name,
        isSpectator: player.isSpectator,
        x: Math.round(10 + Math.random() * 80),
      });
    });

    // ---------------- HOST MODERATION (KICK & SKIP) ----------------
    safeOn('room:kick', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:kick', 8, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = KickPlayerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const { room, kickedSocketId } = await roomManager.kickPlayer(
          parsed.data.roomCode,
          actorId,
          socket.id,
          parsed.data.targetPlayerId
        );
        if (!room) return fail(ack, 'FORBIDDEN');

        if (kickedSocketId) {
          io.to(kickedSocketId).emit('room:kicked', { roomCode: room.code });
          // Works across both single-node and multi-node Redis adapter
          io.in(kickedSocketId).socketsLeave(room.code);
        }
        await emitRoomState(io, room);
        await maybeAdvanceAfterRemovalUnlocked(io, room.code, parsed.data.targetPlayerId);
        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    safeOn('room:skipRound', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:skipRound', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const actorId = meta.playerId;
      await withRoomLock(parsed.data.roomCode, async () => {
        const room = await roomManager.getRoom(parsed.data.roomCode);
        const actor = room?.players.find((p) => p.id === actorId);
        if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== actorId) {
          return fail(ack, 'FORBIDDEN');
        }
        if (!room.gameState) return fail(ack, 'INVALID_STATE');

        const type = room.gameState.type;
        if (type === 'trivia') {
          await advanceTriviaUnlocked(io, room.code);
        } else if (type === 'likely') {
          await advanceLikelyUnlocked(io, room.code);
        } else if (type === 'draw') {
          await advanceDrawUnlocked(io, room.code);
        } else if (type === 'imposter') {
          await advanceImposterUnlocked(io, room.code);
        } else if (type === 'duel') {
          if (room.gameState.stage === 'wait') {
            await triggerDuelGoUnlocked(io, room.code);
          } else if (room.gameState.stage === 'go') {
            await finishDuelRoundUnlocked(io, room.code);
          } else if (room.gameState.stage === 'reveal') {
            await advanceDuelUnlocked(io, room.code);
          }
        } else if (type === 'bomb') {
          await advanceBombUnlocked(io, room.code);
        } else if (type === 'bluff') {
          await advanceBluffUnlocked(io, room.code);
        } else if (type === 'c4' && room.gameState.stage === 'playing') {
          room.gameState.isDraw = true;
          room.gameState.stage = 'podium';
          room.phase = 'results';
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
        }
        if (typeof ack === 'function') ack({ ok: true });
      });
    });

    // ---------------- EXPLICIT LEAVE ----------------
    safeOn('room:leave', async (payload, ack) => {
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId || !meta.roomCode) return fail(ack, 'INVALID_PAYLOAD');
      if (parsed.data.roomCode !== meta.roomCode) return fail(ack, 'FORBIDDEN');

      const leftPlayerId = meta.playerId;
      const roomCode = parsed.data.roomCode;
      await socket.leave(roomCode);
      meta.roomCode = undefined;
      meta.playerId = undefined;

      await withRoomLock(roomCode, async () => {
        const { room, deleted } = await roomManager.removePlayer(roomCode, leftPlayerId, socket.id);
        if (deleted) {
          clearRoomTimer(roomCode);
          clearDrawHintTimers(roomCode);
          clearBombHeatTimers(roomCode);
          clearHostMigrationTimer(roomCode);
        } else if (room) {
          await emitRoomState(io, room);
          await maybeAdvanceAfterRemovalUnlocked(io, room.code, leftPlayerId);
        }
      });
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- DISCONNECT ----------------
    safeOn('disconnect', async () => {
      const remainingIpConns = (connectionsByIp.get(clientIp) ?? 1) - 1;
      if (remainingIpConns <= 0) connectionsByIp.delete(clientIp);
      else connectionsByIp.set(clientIp, remainingIpConns);

      socketRateLimiter.cleanupSocket(socket.id);
      if (meta.roomCode) {
        const roomCode = meta.roomCode;
        const playerId = meta.playerId;
        await withRoomLock(roomCode, async () => {
          const result = await roomManager.markDisconnected(roomCode, socket.id, playerId);
          if (result) {
            await emitRoomState(io, result.room);
            // If zero players remain connected, cancel abandoned game timers so idle rooms cannot leak timers
            if (result.room.players.every((p) => !p.connected)) {
              clearRoomTimer(roomCode);
              clearDrawHintTimers(roomCode);
              clearBombHeatTimers(roomCode);
              clearHostMigrationTimer(roomCode);
              return;
            }
            // Grace-period host migration if host closes tab without clicking Leave
            if (result.player.isHost) {
              const disconnectedHostId = result.player.id;
              clearHostMigrationTimer(roomCode);
              const t = setTimeout(() => {
                hostMigrationTimers.delete(roomCode);
                void withRoomLock(roomCode, async () => {
                  const migrated = await roomManager.migrateHostIfDisconnected(roomCode, disconnectedHostId);
                  if (migrated) {
                    await emitRoomState(io, migrated);
                  }
                }).catch((err) => logger.error({ roomCode, err }, 'Host migration failed'));
              }, HOST_MIGRATION_GRACE_MS);
              hostMigrationTimers.set(roomCode, t);
            }
          }
        });
      }
      logger.debug({ socketId: socket.id, roomCode: meta.roomCode }, 'Socket disconnected');
    });
  });
}
