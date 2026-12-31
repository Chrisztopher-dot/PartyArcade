export type Language = 'sv' | 'en';
export type GameType = 'trivia' | 'imposter' | 'draw' | 'likely' | 'duel' | 'c4' | 'bomb' | 'bluff';
export type ArcadeGameType = 'breaker' | '2048' | 'reflex' | 'wordle' | 'memory' | 'c4' | 'othello' | 'snake' | 'mines';
export type RoomPhase = 'lobby' | 'playing' | 'results';
export type TriviaDifficulty = 'easy' | 'medium' | 'hard' | 'any';
export type TriviaCategory =
  | 'any'
  | 'general'
  | 'science'
  | 'history'
  | 'geography'
  | 'entertainment'
  | 'sports'
  | 'culture';

export interface Player {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  connected: boolean;
  isHost: boolean;
  isSpectator: boolean;
  joinedAt: number;
  lastSeenAt: number;
  streak: number;
  stats: {
    fastAnswers: number;
    imposterWins: number;
    drawWins: number;
    correctGuesses: number;
    bombWins?: number;
    bombWords?: number;
    bluffFools?: number;
    bluffTruths?: number;
  };
}

export interface DrawStroke {
  id: string;
  points: Array<{ x: number; y: number }>;
  color: string;
  size: number;
  tool: 'pen' | 'eraser' | 'fill';
}

export interface DrawPreviewSegment {
  from: { x: number; y: number };
  to: { x: number; y: number };
  color: string;
  size: number;
  tool: 'pen' | 'eraser';
}

export interface GuessMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  isCorrect: boolean;
  timestamp: number;
}

export interface PublicTriviaState {
  type: 'trivia';
  stage: 'question' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  category: TriviaCategory;
  difficulty: TriviaDifficulty;
  dataSource: 'local' | 'api' | 'cache';
  currentQuestion: {
    id: string;
    category: string;
    difficulty: 'easy' | 'medium' | 'hard';
    question: string;
    options: string[];
    source: 'local' | 'api' | 'cache';
  } | null;
  correctIndex: number | null;
  answeredPlayerIds: string[];
  myAnswer: { optionIndex: number; points: number } | null;
  roundPoints: Record<string, number>;
  roundEndsAt: number;
  roundDurationMs: number;
}

export interface PublicImposterState {
  type: 'imposter';
  stage: 'reveal' | 'discuss' | 'vote' | 'results';
  round: number;
  category: string;
  isImposter: boolean;
  secretWord: string | null;
  imposterId: string | null;
  imposterIds: string[];
  firstSpeakerId: string | null;
  votedPlayerIds: string[];
  voteCounts: Record<string, number>;
  readyToVote: string[];
  endsAt: number;
  eliminatedId: string | null;
  imposterWon: boolean | null;
  imposterForfeit?: boolean;
}

export interface PublicDrawState {
  type: 'draw';
  stage: 'drawing' | 'roundEnd' | 'podium';
  round: number;
  totalRounds: number;
  currentDrawerId: string;
  isDrawer: boolean;
  secretWord: string | null;
  hint: string;
  category: string;
  strokes: DrawStroke[];
  guesses: GuessMessage[];
  correctGuessers: string[];
  endsAt: number;
  roundDurationMs: number;
}

export interface PublicLikelyState {
  type: 'likely';
  stage: 'vote' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  prompt: string;
  votedPlayerIds: string[];
  voteCounts: Record<string, number>;
  winnerIds: string[];
  endsAt: number;
}

export interface PublicDuelState {
  type: 'duel';
  stage: 'wait' | 'go' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  endsAt: number;
  roundDurationMs: number;
  roundWinnerId: string | null;
  results: Record<string, { falseStart: boolean; ms?: number; points: number }>;
}

export type C4Cell = 0 | 1 | 2;

export interface PublicC4State {
  type: 'c4';
  stage: 'playing' | 'podium';
  board: C4Cell[][];
  player1Id: string;
  player2Id: string;
  turnPlayerId: string;
  winnerId: string | null;
  winLine: Array<[number, number]>;
  isDraw: boolean;
}

export interface PublicBombState {
  type: 'bomb';
  stage: 'playing' | 'exploded' | 'podium';
  round: number;
  totalRounds: number;
  alivePlayerIds: string[];
  currentHolderId: string;
  combo: string;
  usedWords: string[];
  passCount: number;
  fuseHeat: 'calm' | 'warm' | 'hot';
  lastAcceptedAt: number;
  lastWord: { playerId: string; word: string; points: number; source: 'dict' | 'fallback' } | null;
  eliminatedPlayerId: string | null;
  winnerId: string | null;
  stageEndsAt: number;
}

export interface PublicBluffOption {
  id: string;
  text: string;
  isOwn?: boolean;
  isTruth?: boolean;
  authorIds?: string[];
  voterIds?: string[];
}

export interface PublicBluffState {
  type: 'bluff';
  stage: 'submit' | 'vote' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  question: string;
  submittedPlayerIds: string[];
  mySubmission: string | null;
  options: PublicBluffOption[];
  votedPlayerIds: string[];
  myVoteOptionId: string | null;
  truth: string | null;
  roundPoints: Record<string, number>;
  endsAt: number;
}

export interface RoomSettings {
  language: Language;
  hostIsPlayer: boolean;
  tournamentMode: boolean;
  maxPlayers: number;
  triviaCategory: TriviaCategory;
  triviaDifficulty: TriviaDifficulty;
  triviaRounds: number;
  triviaSeconds: number;
  imposterDiscussSeconds: number;
  imposterCount: 1 | 2;
  drawRoundsPerPlayer: number;
  drawSeconds: number;
  likelyRounds: number;
  bluffRounds?: number;
  customWords: string[];
}

export interface PublicRoomState {
  code: string;
  hostPlayerId: string;
  phase: RoomPhase;
  selectedGame: GameType;
  settings: RoomSettings;
  players: Player[];
  gamesPlayed: number;
  gameState:
    | PublicTriviaState
    | PublicImposterState
    | PublicDrawState
    | PublicLikelyState
    | PublicDuelState
    | PublicC4State
    | PublicBombState
    | PublicBluffState
    | null;
  serverTime: number;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  playerName: string;
  isSpectator: boolean;
  x: number;
}

export type AchievementId =
  | 'quick_thinker'
  | 'master_detective'
  | 'polyglot'
  | 'artist'
  | 'tile_master'
  | 'reflex_pro'
  | 'word_wizard'
  | 'daily_streaker';
