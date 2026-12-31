export type Language = 'sv' | 'en';
export type GameType = 'trivia' | 'imposter' | 'draw' | 'likely' | 'duel' | 'c4' | 'bomb' | 'bluff';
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
  /** Cryptographic reconnect secret — NEVER broadcast in PublicRoomState. */
  sessionToken: string;
  socketId: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  connected: boolean;
  isHost: boolean;
  isSpectator: boolean;
  /** True when auto-assigned spectator due to joining mid-game / full room (promoted on return to lobby). */
  autoSpectator?: boolean;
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

export interface TriviaQuestion {
  id: string;
  category: string;
  difficulty: 'easy' | 'medium' | 'hard';
  question: string;
  options: string[];
  correctIndex: number;
  source: 'local' | 'api' | 'cache';
}

export interface TriviaGameState {
  type: 'trivia';
  stage: 'question' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  category: TriviaCategory;
  difficulty: TriviaDifficulty;
  dataSource: 'local' | 'api' | 'cache';
  questions: TriviaQuestion[];
  currentQuestion: Omit<TriviaQuestion, 'correctIndex'> | null;
  correctIndex: number | null;
  answers: Record<string, { optionIndex: number; answeredAt: number; points: number }>;
  roundStartedAt: number;
  roundEndsAt: number;
  roundDurationMs: number;
}

export interface ImposterGameState {
  type: 'imposter';
  stage: 'reveal' | 'discuss' | 'vote' | 'results';
  round: number;
  category: string;
  secretWord: string;
  imposterId: string;
  imposterIds: string[];
  firstSpeakerId: string | null;
  votes: Record<string, string>; // voterId -> targetId
  readyToVote: string[];
  endsAt: number;
  eliminatedId: string | null;
  imposterWon: boolean | null;
  imposterForfeit?: boolean;
  wordRevealed: boolean;
}

export interface DrawStroke {
  id: string;
  points: Array<{ x: number; y: number }>;
  color: string;
  size: number;
  tool: 'pen' | 'eraser' | 'fill';
}

export interface GuessMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  isCorrect: boolean;
  timestamp: number;
}

export interface DrawGameState {
  type: 'draw';
  stage: 'drawing' | 'roundEnd' | 'podium';
  round: number;
  totalRounds: number;
  drawerOrder: string[];
  /** Index of the next drawer to select from drawerOrder (prevents skipping when a drawer leaves). */
  nextDrawerIdx?: number;
  currentDrawerId: string;
  secretWord: string;
  hint: string;
  revealedIndices: number[];
  category: string;
  /** Kept empty when strokes are persisted in Redis list (`draw:strokes:<CODE>`). */
  strokes: DrawStroke[];
  guesses: GuessMessage[];
  correctGuessers: string[]; // playerIds who guessed correctly this round
  endsAt: number;
  roundStartedAt: number;
  roundDurationMs: number;
}

export interface LikelyGameState {
  type: 'likely';
  stage: 'vote' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  prompts: string[];
  currentPrompt: string;
  votes: Record<string, string>;
  winnerIds: string[];
  endsAt: number;
}

export interface DuelGameState {
  type: 'duel';
  stage: 'wait' | 'go' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  goAt: number;
  endsAt: number;
  roundDurationMs: number;
  roundWinnerId: string | null;
  results: Record<string, { falseStart: boolean; ms?: number; points: number }>;
}

export type C4Cell = 0 | 1 | 2;

export interface C4GameState {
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

export interface BombGameState {
  type: 'bomb';
  stage: 'playing' | 'exploded' | 'podium';
  round: number;
  totalRounds: number;
  alivePlayerIds: string[];
  currentHolderId: string;
  combo: string;
  usedWords: string[];
  passCount: number;
  fuseStartedAt: number;
  /** Secret server-only fuse expiration — NEVER sent to clients. */
  fuseEndsAt: number;
  lastAcceptedAt: number;
  lastWord: { playerId: string; word: string; points: number; source: 'dict' | 'fallback' } | null;
  eliminatedPlayerId: string | null;
  winnerId: string | null;
  stageEndsAt: number;
}

export interface BluffOption {
  id: string;
  text: string;
  isTruth: boolean;
  authorIds: string[];
}

export interface BluffGameState {
  type: 'bluff';
  stage: 'submit' | 'vote' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  prompts: Array<{ id: string; question: string; truth: string }>;
  currentQuestion: string;
  truth: string;
  submissions: Record<string, string>; // playerId -> lie text
  options: BluffOption[]; // populated on entering 'vote'
  votes: Record<string, string>; // voterId -> optionId
  roundPoints: Record<string, number>;
  endsAt: number;
}

export type ActiveGameState =
  | TriviaGameState
  | ImposterGameState
  | DrawGameState
  | LikelyGameState
  | DuelGameState
  | C4GameState
  | BombGameState
  | BluffGameState;

export interface RoomSettings {
  language: Language;
  hostIsPlayer: boolean; // false = Dual-Screen TV/Host mode
  tournamentMode: boolean; // Keep cumulative scores across games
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

export interface Room {
  code: string;
  hostPlayerId: string;
  phase: RoomPhase;
  selectedGame: GameType;
  settings: RoomSettings;
  players: Player[];
  gamesPlayed: number;
  gameState: ActiveGameState | null;
  createdAt: number;
  updatedAt: number;
}

/** Sanitized view sent to each individual client (hides secret info per role). */
export interface PublicTriviaState {
  type: 'trivia';
  stage: 'question' | 'reveal' | 'podium';
  round: number;
  totalRounds: number;
  category: TriviaCategory;
  difficulty: TriviaDifficulty;
  dataSource: 'local' | 'api' | 'cache';
  currentQuestion: Omit<TriviaQuestion, 'correctIndex'> | null;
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
  secretWord: string | null; // null for imposter until results
  imposterId: string | null; // null until results
  imposterIds: string[]; // empty until results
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
  secretWord: string | null; // shown to drawer, host TV, or at roundEnd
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
  /** Qualitative heat level so clients can accelerate ticks without leaking exact fuseEndsAt. */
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
  /** True when the viewing player authored this bluff option (prevents self-voting even with punctuation variants). */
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

export interface PublicRoomState {
  code: string;
  hostPlayerId: string;
  phase: RoomPhase;
  selectedGame: GameType;
  settings: RoomSettings;
  players: Array<Omit<Player, 'socketId' | 'sessionToken'>>;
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

export interface ReactionPayload {
  id: string;
  emoji: string;
  playerName: string;
  isSpectator: boolean;
  x: number;
}
