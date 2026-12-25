import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { BLUFF_PROMPTS, normalizeBluffAnswer } from '../data/bluffPrompts.js';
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
import { clearRoomCustomPacks, getRoomCustomTrivia, getRoomCustomWords } from '../services/customPackService.js';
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
  gs.eliminatedPlayerId = null;
  gs.stageEndsAt = 0;
}

async function explodeBomb(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  clearBombHeatTimers(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bomb') return;
  const gs = room.gameState;
  if (gs.stage !== 'playing') return;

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
    scheduleRoomTimer(roomCode, BOMB_ROUND_END_MS, () => advanceBomb(io, roomCode));
  } else {
    gs.stageEndsAt = Date.now() + BOMB_EXPLODE_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, BOMB_EXPLODE_REVEAL_MS, () => advanceBomb(io, roomCode));
  }
}

async function advanceBomb(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bomb') return;
  const gs = room.gameState;

  if (gs.stage === 'playing') {
    await explodeBomb(io, roomCode);
    return;
  }

  if (gs.alivePlayerIds.length <= 1) {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      gs.stageEndsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      return;
    }
    // Next round — revive all active contestants
    const contestants = getActiveContestants(room);
    gs.round += 1;
    gs.alivePlayerIds = contestants.map((p) => p.id);
    gs.winnerId = null;
    gs.lastWord = null;
    const firstHolder = gs.alivePlayerIds[crypto.randomInt(0, gs.alivePlayerIds.length)];
    startNewBombFuse(gs, firstHolder, room.settings.language);
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleBombHeatUpdates(io, roomCode, gs.fuseStartedAt, gs.fuseEndsAt);
    scheduleRoomTimer(roomCode, gs.fuseEndsAt - Date.now(), () => explodeBomb(io, roomCode));
    return;
  }

  // Continue current round with remaining alive players
  const holder = gs.alivePlayerIds[crypto.randomInt(0, gs.alivePlayerIds.length)];
  startNewBombFuse(gs, holder, room.settings.language);
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  scheduleBombHeatUpdates(io, roomCode, gs.fuseStartedAt, gs.fuseEndsAt);
  scheduleRoomTimer(roomCode, gs.fuseEndsAt - Date.now(), () => explodeBomb(io, roomCode));
}

async function openBluffVoting(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;
  if (gs.stage !== 'submit') return;

  const grouped = new Map<string, { text: string; authorIds: string[] }>();
  const normTruth = normalizeBluffAnswer(gs.truth);

  for (const [playerId, rawLie] of Object.entries(gs.submissions)) {
    const norm = normalizeBluffAnswer(rawLie);
    if (!norm || norm === normTruth) continue;
    const existing = grouped.get(norm);
    if (existing) {
      existing.authorIds.push(playerId);
    } else {
      grouped.set(norm, { text: rawLie, authorIds: [playerId] });
    }
  }

  const options: BluffOption[] = [
    { id: 'truth', text: gs.truth, isTruth: true, authorIds: [] },
    ...Array.from(grouped.values()).map((entry, idx) => ({
      id: `lie-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      text: entry.text,
      isTruth: false,
      authorIds: entry.authorIds,
    })),
  ];

  gs.options = cryptoShuffle(options);
  gs.votes = {};
  gs.roundPoints = {};
  gs.stage = 'vote';
  gs.endsAt = Date.now() + BLUFF_VOTE_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  scheduleRoomTimer(roomCode, BLUFF_VOTE_MS, () => revealBluffRound(io, roomCode));
}

async function revealBluffRound(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;
  if (gs.stage !== 'vote') return;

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
  scheduleRoomTimer(roomCode, BLUFF_REVEAL_MS, () => advanceBluff(io, roomCode));
}

async function advanceBluff(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'bluff') return;
  const gs = room.gameState;

  if (gs.stage === 'submit') {
    await openBluffVoting(io, roomCode);
    return;
  }
  if (gs.stage === 'vote') {
    await revealBluffRound(io, roomCode);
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
  scheduleRoomTimer(roomCode, BLUFF_SUBMIT_MS, () => openBluffVoting(io, roomCode));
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

function scheduleDrawHints(io: Server, roomCode: string, roundDurationMs: number): void {
  clearDrawHintTimers(roomCode);
  const timers: NodeJS.Timeout[] = [];
  const revealAtMs = [Math.round(roundDurationMs * 0.5), Math.round(roundDurationMs * 0.75)];
  for (const delay of revealAtMs) {
    const t = setTimeout(() => {
      void (async () => {
        const room = await roomManager.getRoom(roomCode);
        if (!room || !room.gameState || room.gameState.type !== 'draw' || room.gameState.stage !== 'drawing') return;
        const gs = room.gameState;
        const nextIdx = pickNextRevealIndex(gs.secretWord, gs.revealedIndices ?? []);
        if (nextIdx === null) return;
        gs.revealedIndices = [...(gs.revealedIndices ?? []), nextIdx];
        gs.hint = buildWordHint(gs.secretWord, gs.revealedIndices);
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);
      })().catch((err) => logger.error({ roomCode, err }, 'Draw hint timer failed'));
    }, delay);
    timers.push(t);
  }
  drawHintTimers.set(roomCode, timers);
}

async function advanceTrivia(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'trivia') return;
  const gs = room.gameState;

  if (gs.stage === 'question') {
    gs.stage = 'reveal';
    gs.roundEndsAt = Date.now() + TRIVIA_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, TRIVIA_REVEAL_MS, () => advanceTrivia(io, roomCode));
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
    scheduleRoomTimer(roomCode, gs.roundDurationMs, () => advanceTrivia(io, roomCode));
  }
}

async function advanceImposter(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;

  if (gs.stage === 'reveal') {
    const discussMs = (room.settings.imposterDiscussSeconds ?? 90) * 1000;
    gs.stage = 'discuss';
    gs.endsAt = Date.now() + discussMs;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, discussMs, () => advanceImposter(io, roomCode));
    return;
  }

  if (gs.stage === 'discuss') {
    gs.stage = 'vote';
    gs.endsAt = Date.now() + IMPOSTER_VOTE_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, IMPOSTER_VOTE_MS, () => finalizeImposterVote(io, roomCode));
    return;
  }

  if (gs.stage === 'vote') {
    await finalizeImposterVote(io, roomCode);
  }
}

async function finalizeImposterVote(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;
  if (gs.stage === 'results') return;

  const { topId: eliminatedId } = tallyVotes(gs.votes);
  const imposterIds = gs.imposterIds?.length ? gs.imposterIds : [gs.imposterId];

  const imposterWon = !eliminatedId || !imposterIds.includes(eliminatedId);
  gs.eliminatedId = eliminatedId;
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

async function advanceDraw(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  clearDrawHintTimers(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'draw') return;
  const gs = room.gameState;

  if (gs.stage === 'drawing') {
    gs.stage = 'roundEnd';
    gs.endsAt = Date.now() + DRAW_REVEAL_MS;
    await roomManager.saveRoom(room);
    await emitRoomState(io, room);
    scheduleRoomTimer(roomCode, DRAW_REVEAL_MS, () => advanceDraw(io, roomCode));
    return;
  }

  if (gs.stage === 'roundEnd') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      logger.info({ roomCode }, 'Draw & Guess game finished');
      return;
    }

    const activeIds = getActiveContestants(room).map((p) => p.id);
    if (activeIds.length === 0) return;

    gs.round += 1;
    const validOrder = gs.drawerOrder.filter((id) => activeIds.includes(id));
    const order = validOrder.length > 0 ? validOrder : activeIds;
    gs.drawerOrder = order;
    const nextDrawerId = order[(gs.round - 1) % order.length];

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
    scheduleDrawHints(io, roomCode, drawMs);
    scheduleRoomTimer(roomCode, drawMs, () => advanceDraw(io, roomCode));
  }
}

async function finalizeLikelyVote(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;
  if (gs.stage !== 'vote') return;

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
  scheduleRoomTimer(roomCode, LIKELY_REVEAL_MS, () => advanceLikely(io, roomCode));
}

async function advanceLikely(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;

  if (gs.stage === 'vote') {
    await finalizeLikelyVote(io, roomCode);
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
    scheduleRoomTimer(roomCode, LIKELY_VOTE_MS, () => finalizeLikelyVote(io, roomCode));
  }
}

async function triggerDuelGo(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'wait') return;

  const now = Date.now();
  gs.stage = 'go';
  gs.goAt = now;
  gs.roundDurationMs = DUEL_GO_WINDOW_MS;
  gs.endsAt = now + DUEL_GO_WINDOW_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  scheduleRoomTimer(roomCode, DUEL_GO_WINDOW_MS, () => finishDuelRound(io, roomCode));
}

async function finishDuelRound(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'go') return;

  gs.stage = 'reveal';
  gs.endsAt = Date.now() + DUEL_REVEAL_MS;
  gs.roundDurationMs = DUEL_REVEAL_MS;
  await roomManager.saveRoom(room);
  await emitRoomState(io, room);
  scheduleRoomTimer(roomCode, DUEL_REVEAL_MS, () => advanceDuel(io, roomCode));
}

async function advanceDuel(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;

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
  scheduleRoomTimer(roomCode, delayMs, () => triggerDuelGo(io, roomCode));
}

/** Check if active game can/should advance after a player leaves or is kicked. */
async function maybeAdvanceAfterRemoval(io: Server, roomCode: string, removedPlayerId: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState) return;
  const connected = getActiveContestants(room).filter((p) => p.connected);
  if (connected.length === 0) return;

  const gs = room.gameState;
  if (gs.type === 'trivia' && gs.stage === 'question') {
    if (connected.every((p) => gs.answers[p.id])) await advanceTrivia(io, roomCode);
  } else if (gs.type === 'imposter' && gs.stage === 'vote') {
    if (connected.every((p) => gs.votes[p.id])) await finalizeImposterVote(io, roomCode);
  } else if (gs.type === 'imposter' && gs.stage === 'discuss') {
    if (gs.readyToVote.filter((id) => connected.some((p) => p.id === id)).length >= Math.ceil(connected.length / 2)) {
      await advanceImposter(io, roomCode);
    }
  } else if (gs.type === 'likely' && gs.stage === 'vote') {
    if (connected.every((p) => gs.votes[p.id])) await finalizeLikelyVote(io, roomCode);
  } else if (gs.type === 'duel' && gs.stage === 'go') {
    if (connected.every((p) => gs.results[p.id])) await finishDuelRound(io, roomCode);
  } else if (gs.type === 'bomb' && gs.stage === 'playing') {
    gs.alivePlayerIds = gs.alivePlayerIds.filter((id) => id !== removedPlayerId);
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
      scheduleRoomTimer(roomCode, BOMB_ROUND_END_MS, () => advanceBomb(io, roomCode));
    } else if (gs.currentHolderId === removedPlayerId) {
      gs.currentHolderId = gs.alivePlayerIds[0];
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
    }
  } else if (gs.type === 'bluff' && gs.stage === 'submit') {
    if (connected.every((p) => gs.submissions[p.id])) await openBluffVoting(io, roomCode);
  } else if (gs.type === 'bluff' && gs.stage === 'vote') {
    if (connected.every((p) => gs.votes[p.id])) await revealBluffRound(io, roomCode);
  } else if (gs.type === 'draw' && gs.stage === 'drawing') {
    if (gs.currentDrawerId === removedPlayerId) {
      await advanceDraw(io, roomCode);
      return;
    }
    const eligible = connected.filter((p) => p.id !== gs.currentDrawerId);
    if (eligible.length > 0 && eligible.every((p) => gs.correctGuessers.includes(p.id))) {
      await advanceDraw(io, roomCode);
    }
  }
}

export function registerSocketHandlers(io: Server): void {
  io.on('connection', (socket: Socket) => {
    const meta: SocketMeta = {};
    logger.debug({ socketId: socket.id }, 'Socket connected');

    const fail = (ack: unknown, error: string) => {
      if (typeof ack === 'function') ack({ ok: false, error });
    };

    socket.on('room:create', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:create', 5, 10_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = CreateRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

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

    socket.on('room:join', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:join', 8, 10_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = JoinRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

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

    socket.on('room:reconnect', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:reconnect', 6, 10_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ReconnectRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, 'INVALID_PAYLOAD');

      const result = await roomManager.reconnectPlayer(
        parsed.data.roomCode,
        parsed.data.playerId,
        parsed.data.sessionToken,
        socket.id
      );
      if (!result) return fail(ack, 'SESSION_EXPIRED');

      if (result.player.isHost) {
        clearHostMigrationTimer(result.room.code);
      }

      meta.roomCode = result.room.code;
      meta.playerId = result.player.id;
      await socket.join(result.room.code);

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

    socket.on('room:updateSettings', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:updateSettings', 15, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = UpdateSettingsSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const existing = await roomManager.getRoom(parsed.data.roomCode);
      const actor = existing?.players.find((p) => p.id === meta.playerId);
      if (!existing || !actor || actor.socketId !== socket.id) return fail(ack, 'FORBIDDEN');

      const languageChanged = Boolean(parsed.data.language && parsed.data.language !== existing.settings.language);
      const room = await roomManager.updateSettings(parsed.data.roomCode, meta.playerId, parsed.data);
      if (!room) return fail(ack, 'FORBIDDEN');

      if (languageChanged && !parsed.data.customWords) {
        await clearRoomCustomPacks(room.code);
      }

      await emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:returnToLobby', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:returnToLobby', 5, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }

      clearRoomTimer(room.code);
      clearDrawHintTimers(room.code);
      clearBombHeatTimers(room.code);
      await roomManager.clearDrawStrokes(room.code);
      room.phase = 'lobby';
      room.gameState = null;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:startGame', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:startGame', 5, 10_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = StartGameSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }

      const game = parsed.data.game ?? room.selectedGame;
      const contestants = getActiveContestants(room);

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
        for (const p of contestants) {
          p.score = 0;
          p.streak = 0;
        }
      }

      if (game === 'trivia') {
        const customTrivia = await getRoomCustomTrivia(room.code);
        const triviaMs = (room.settings.triviaSeconds ?? 15) * 1000;
        let questions = customTrivia;
        let source: 'local' | 'api' | 'cache' = 'api';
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
        scheduleRoomTimer(room.code, triviaMs, () => advanceTrivia(io, room.code));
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
        scheduleRoomTimer(room.code, IMPOSTER_REVEAL_MS, () => advanceImposter(io, room.code));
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
        scheduleDrawHints(io, room.code, drawMs);
        scheduleRoomTimer(room.code, drawMs, () => advanceDraw(io, room.code));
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
        scheduleRoomTimer(room.code, LIKELY_VOTE_MS, () => finalizeLikelyVote(io, room.code));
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
        scheduleRoomTimer(room.code, delayMs, () => triggerDuelGo(io, room.code));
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
        scheduleRoomTimer(room.code, fuseMs, () => explodeBomb(io, room.code));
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
        scheduleRoomTimer(room.code, BLUFF_SUBMIT_MS, () => openBluffVoting(io, room.code));
        logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Bluffa Rätt started');
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- ORDBOMB (HOT POTATO) ----------------
    socket.on('bomb:submit', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bomb:submit', 12, 3_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BombSubmitSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'bomb') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'playing') return fail(ack, 'ROUND_CLOSED');
      if (gs.currentHolderId !== meta.playerId) return fail(ack, 'NOT_YOUR_TURN');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator || !gs.alivePlayerIds.includes(player.id)) {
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

      // Speed boost: trim fuse slightly when passing fast, but keep at least 2.2s fair window
      const remaining = gs.fuseEndsAt - now;
      const nextRemaining =
        remaining < 2_200
          ? 2_200 + crypto.randomInt(0, 700)
          : Math.max(2_200, remaining - (gs.passCount >= 3 ? 350 : 0));
      gs.fuseEndsAt = now + nextRemaining;

      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      scheduleBombHeatUpdates(io, room.code, gs.fuseStartedAt, gs.fuseEndsAt);
      scheduleRoomTimer(room.code, nextRemaining, () => explodeBomb(io, room.code));
      if (typeof ack === 'function') ack({ ok: true, points, word: check.word });
    });

    // ---------------- BLUFFA RÄTT (FIBBAGE) ----------------
    socket.on('bluff:submit', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bluff:submit', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BluffSubmitSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'bluff') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'submit') return fail(ack, 'ROUND_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');

      if (normalizeBluffAnswer(parsed.data.text) === normalizeBluffAnswer(gs.truth)) {
        return fail(ack, 'MATCHES_TRUTH');
      }

      gs.submissions[player.id] = parsed.data.text;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);

      const connected = getActiveContestants(room).filter((p) => p.connected);
      if (connected.length > 0 && connected.every((p) => gs.submissions[p.id])) {
        await openBluffVoting(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('bluff:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'bluff:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = BluffVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'bluff') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
      const option = gs.options.find((o) => o.id === parsed.data.optionId);
      if (!option) return fail(ack, 'INVALID_TARGET');
      if (option.authorIds.includes(player.id)) return fail(ack, 'CANT_VOTE_OWN');

      gs.votes[player.id] = option.id;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);

      const connected = getActiveContestants(room).filter((p) => p.connected);
      if (connected.length > 0 && connected.every((p) => gs.votes[p.id])) {
        await revealBluffRound(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- ONLINE 1v1 CONNECT FOUR ----------------
    socket.on('c4:move', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'c4:move', 8, 2_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = C4MoveSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'c4') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'playing') return fail(ack, 'ROUND_CLOSED');
      if (gs.turnPlayerId !== meta.playerId) return fail(ack, 'NOT_YOUR_TURN');

      const disc: 1 | 2 = meta.playerId === gs.player1Id ? 1 : 2;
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
        gs.turnPlayerId = meta.playerId === gs.player1Id ? gs.player2Id : gs.player1Id;
      }

      await roomManager.saveRoom(room);
      await emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- REACTION DUEL ----------------
    socket.on('duel:tap', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'duel:tap', 8, 2_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DuelTapSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'duel') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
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
          scheduleRoomTimer(room.code, DUEL_REVEAL_MS, () => advanceDuel(io, room.code));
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
        const orderIndex = Object.values(gs.results).filter((r) => !r.falseStart).length;
        const points = Math.max(200, Math.round(700 - orderIndex * 150 - Math.min(300, ms / 4)));
        gs.results[player.id] = { falseStart: false, ms, points };
        player.score += points;
        if (!gs.roundWinnerId) gs.roundWinnerId = player.id;
        await roomManager.saveRoom(room);
        await emitRoomState(io, room);

        const connected = getActiveContestants(room).filter((p) => p.connected);
        if (connected.length > 0 && connected.every((p) => gs.results[p.id])) {
          await finishDuelRound(io, room.code);
        }
        if (typeof ack === 'function') ack({ ok: true, ms, points });
        return;
      }

      return fail(ack, 'ROUND_CLOSED');
    });

    // ---------------- MOST LIKELY TO ----------------
    socket.on('likely:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'likely:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'likely') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

      const voter = room.players.find((p) => p.id === meta.playerId);
      if (!voter || voter.isSpectator) return fail(ack, 'SPECTATOR');
      const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
      if (!targetExists) return fail(ack, 'INVALID_TARGET');

      gs.votes[voter.id] = parsed.data.targetPlayerId;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);

      const connected = getActiveContestants(room).filter((p) => p.connected);
      if (connected.length > 0 && connected.every((p) => gs.votes[p.id])) {
        await finalizeLikelyVote(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- TRIVIA ----------------
    socket.on('trivia:answer', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'trivia:answer', 4, 3000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = TriviaAnswerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'trivia') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'question') return fail(ack, 'ROUND_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
      if (gs.answers[player.id]) return fail(ack, 'ALREADY_ANSWERED');

      const now = Date.now();
      const remaining = Math.max(0, gs.roundEndsAt - now);
      const isCorrect = parsed.data.optionIndex === gs.correctIndex;
      const points = calculateTriviaPoints(isCorrect, remaining, gs.roundDurationMs ?? 15_000);

      gs.answers[player.id] = {
        optionIndex: parsed.data.optionIndex,
        answeredAt: now,
        points,
      };

      if (isCorrect) {
        player.score += points;
        player.streak += 1;
        if (remaining > (gs.roundDurationMs ?? 15_000) * 0.7) {
          player.stats.fastAnswers += 1;
        }
      } else {
        player.streak = 0;
      }

      await roomManager.saveRoom(room);
      await emitRoomState(io, room);

      const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
      if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.answers[p.id])) {
        await advanceTrivia(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- IMPOSTER ----------------
    socket.on('imposter:startVoting', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'imposter:startVoting', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'discuss') return fail(ack, 'INVALID_STAGE');

      if (room.hostPlayerId === meta.playerId) {
        await advanceImposter(io, room.code);
      } else {
        if (!gs.readyToVote.includes(meta.playerId)) {
          gs.readyToVote.push(meta.playerId);
        }
        const contestants = getActiveContestants(room).filter((p) => p.connected);
        if (gs.readyToVote.length >= Math.ceil(contestants.length / 2)) {
          await advanceImposter(io, room.code);
        } else {
          await roomManager.saveRoom(room);
          await emitRoomState(io, room);
        }
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('imposter:vote', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'imposter:vote', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

      const voter = room.players.find((p) => p.id === meta.playerId);
      if (!voter || voter.isSpectator) return fail(ack, 'SPECTATOR');

      const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
      if (!targetExists) return fail(ack, 'INVALID_TARGET');

      gs.votes[voter.id] = parsed.data.targetPlayerId;
      await roomManager.saveRoom(room);
      await emitRoomState(io, room);

      const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
      if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.votes[p.id])) {
        await finalizeImposterVote(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- DRAW & GUESS (Atomic Redis list + live preview) ----------------
    socket.on('draw:preview', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:preview', 60, 1000)) return;
      const parsed = DrawPreviewSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      if (room.gameState.stage !== 'drawing' || room.gameState.currentDrawerId !== meta.playerId) return;

      socket.to(room.code).emit('draw:preview', {
        from: parsed.data.from,
        to: parsed.data.to,
        color: parsed.data.color,
        size: parsed.data.size,
        tool: parsed.data.tool,
      });
    });

    socket.on('draw:stroke', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:stroke', 45, 1000)) return;
      const parsed = DrawStrokeSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;

      // Append atomically to Redis list — zero read-modify-write race with guesses/clears/undo
      await roomManager.pushDrawStroke(room.code, parsed.data.stroke);
      socket.to(room.code).emit('draw:stroke', parsed.data.stroke);
    });

    socket.on('draw:clear', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:clear', 5, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;

      await roomManager.clearDrawStrokes(room.code);
      io.to(room.code).emit('draw:clear');
    });

    socket.on('draw:undo', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:undo', 12, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;

      const popped = await roomManager.popDrawStroke(room.code);
      if (!popped) return;
      // Lightweight delta event instead of rebroadcasting all strokes inside room:state
      io.to(room.code).emit('draw:undo', { strokeId: popped.id });
    });

    socket.on('draw:guess', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'draw:guess', 6, 3000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DrawGuessSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'drawing') return fail(ack, 'ROUND_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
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
        await advanceDraw(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true, isCorrect });
    });

    // ---------------- REACTIONS (Players & Spectators) ----------------
    socket.on('reaction:send', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'reaction:send', 5, 2000)) return;
      const parsed = ReactionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player) return;

      io.to(room.code).emit('reaction:new', {
        id: crypto.randomUUID(),
        emoji: parsed.data.emoji,
        playerName: player.name,
        isSpectator: player.isSpectator,
        x: Math.round(10 + Math.random() * 80),
      });
    });

    // ---------------- HOST MODERATION (KICK & SKIP) ----------------
    socket.on('room:kick', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:kick', 8, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = KickPlayerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const { room, kickedSocketId } = await roomManager.kickPlayer(
        parsed.data.roomCode,
        meta.playerId,
        socket.id,
        parsed.data.targetPlayerId
      );
      if (!room) return fail(ack, 'FORBIDDEN');

      if (kickedSocketId) {
        io.to(kickedSocketId).emit('room:kicked', { roomCode: room.code });
        const targetSocket = io.sockets.sockets.get(kickedSocketId);
        if (targetSocket) {
          await targetSocket.leave(room.code);
        }
      }
      await emitRoomState(io, room);
      await maybeAdvanceAfterRemoval(io, room.code, parsed.data.targetPlayerId);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:skipRound', async (payload, ack) => {
      if (!(await socketRateLimiter.allowAsync(socket.id, 'room:skipRound', 6, 5_000))) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }
      if (!room.gameState) return fail(ack, 'INVALID_STATE');

      const type = room.gameState.type;
      if (type === 'trivia') {
        await advanceTrivia(io, room.code);
      } else if (type === 'likely') {
        await advanceLikely(io, room.code);
      } else if (type === 'draw') {
        await advanceDraw(io, room.code);
      } else if (type === 'imposter') {
        await advanceImposter(io, room.code);
      } else if (type === 'duel') {
        if (room.gameState.stage === 'wait') {
          await triggerDuelGo(io, room.code);
        } else if (room.gameState.stage === 'go') {
          await finishDuelRound(io, room.code);
        } else if (room.gameState.stage === 'reveal') {
          await advanceDuel(io, room.code);
        }
      } else if (type === 'bomb') {
        await advanceBomb(io, room.code);
      } else if (type === 'bluff') {
        await advanceBluff(io, room.code);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- EXPLICIT LEAVE ----------------
    socket.on('room:leave', async (payload, ack) => {
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const leftPlayerId = meta.playerId;
      const roomCode = parsed.data.roomCode;
      const { room, deleted } = await roomManager.removePlayer(roomCode, leftPlayerId, socket.id);
      await socket.leave(roomCode);
      meta.roomCode = undefined;
      meta.playerId = undefined;

      if (deleted) {
        clearRoomTimer(roomCode);
        clearDrawHintTimers(roomCode);
        clearBombHeatTimers(roomCode);
        clearHostMigrationTimer(roomCode);
      } else if (room) {
        await emitRoomState(io, room);
        await maybeAdvanceAfterRemoval(io, room.code, leftPlayerId);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- DISCONNECT ----------------
    socket.on('disconnect', async () => {
      socketRateLimiter.cleanupSocket(socket.id);
      if (meta.roomCode) {
        const roomCode = meta.roomCode;
        const result = await roomManager.markDisconnected(roomCode, socket.id);
        if (result) {
          await emitRoomState(io, result.room);
          // Grace-period host migration if host closes tab without clicking Leave
          if (result.player.isHost) {
            const disconnectedHostId = result.player.id;
            clearHostMigrationTimer(roomCode);
            const t = setTimeout(() => {
              hostMigrationTimers.delete(roomCode);
              void (async () => {
                const migrated = await roomManager.migrateHostIfDisconnected(roomCode, disconnectedHostId);
                if (migrated) {
                  await emitRoomState(io, migrated);
                }
              })().catch((err) => logger.error({ roomCode, err }, 'Host migration failed'));
            }, HOST_MIGRATION_GRACE_MS);
            hostMigrationTimers.set(roomCode, t);
          }
        }
      }
      logger.debug({ socketId: socket.id, roomCode: meta.roomCode }, 'Socket disconnected');
    });
  });
}
