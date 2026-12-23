export type Language = 'sv' | 'en';
export type GameType = 'trivia' | 'imposter' | 'draw' | 'likely' | 'duel';
export type RoomPhase = 'lobby' | 'playing' | 'results';
export type TriviaDifficulty = 'easy' | 'medium' | 'hard' | 'any';
export type TriviaCategory = 'any' | 'general' | 'science' | 'history' | 'geography' | 'entertainment' | 'sports' | 'culture';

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
  joinedAt: number;
  lastSeenAt: number;
  streak: number;
  stats: {
    fastAnswers: number;
    imposterWins: number;
    drawWins: number;
    correctGuesses: number;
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
}

export interface ImposterGameState {
  type: 'imposter';
  stage: 'reveal' | 'discuss' | 'vote' | 'results';
  round: number;
  category: string;
  secretWord: string;
  imposterId: string;
  votes: Record<string, string>; // voterId -> targetId
  readyToVote: string[];
  endsAt: number;
  eliminatedId: string | null;
  imposterWon: boolean | null;
  wordRevealed: boolean;
}

export interface DrawStroke {
  id: string;
  points: Array<{ x: number; y: number }>;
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

export interface DrawGameState {
  type: 'draw';
  stage: 'drawing' | 'roundEnd' | 'podium';
  round: number;
  totalRounds: number;
  drawerOrder: string[];
  currentDrawerId: string;
  secretWord: string;
  hint: string;
  category: string;
  strokes: DrawStroke[];
  guesses: GuessMessage[];
  correctGuessers: string[]; // playerIds who guessed correctly this round
  endsAt: number;
  roundStartedAt: number;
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
  roundWinnerId: string | null;
  results: Record<string, { falseStart: boolean; ms?: number; points: number }>;
}

export type ActiveGameState =
  | TriviaGameState
  | ImposterGameState
  | DrawGameState
  | LikelyGameState
  | DuelGameState;

export interface RoomSettings {
  language: Language;
  hostIsPlayer: boolean; // false = Dual-Screen TV/Host mode
  tournamentMode: boolean; // Keep cumulative scores across games
  maxPlayers: number;
  triviaCategory: TriviaCategory;
  triviaDifficulty: TriviaDifficulty;
  triviaRounds: number;
  drawRoundsPerPlayer: number;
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
}

export interface PublicImposterState {
  type: 'imposter';
  stage: 'reveal' | 'discuss' | 'vote' | 'results';
  round: number;
  category: string;
  isImposter: boolean;
  secretWord: string | null; // null for imposter until results
  imposterId: string | null; // null until results
  votedPlayerIds: string[];
  voteCounts: Record<string, number>;
  readyToVote: string[];
  endsAt: number;
  eliminatedId: string | null;
  imposterWon: boolean | null;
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
  roundWinnerId: string | null;
  results: Record<string, { falseStart: boolean; ms?: number; points: number }>;
}

export interface PublicRoomState {
  code: string;
  hostPlayerId: string;
  phase: RoomPhase;
  selectedGame: GameType;
  settings: RoomSettings;
  players: Array<Omit<Player, 'socketId' | 'sessionToken'>>;
  gamesPlayed: number;
  gameState: PublicTriviaState | PublicImposterState | PublicDrawState | PublicLikelyState | PublicDuelState | null;
  serverTime: number;
}

export interface ReactionPayload {
  id: string;
  emoji: string;
  playerName: string;
  isSpectator: boolean;
  x: number;
}
