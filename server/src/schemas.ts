import { z } from 'zod';

/** Strip ASCII control chars, collapse whitespace, trim, and cap length. */
export function sanitizeText(input: string, maxLength: number): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export const LanguageSchema = z.enum(['sv', 'en']);
export const GameTypeSchema = z.enum(['trivia', 'imposter', 'draw', 'likely', 'duel']);
export const TriviaDifficultySchema = z.enum(['easy', 'medium', 'hard', 'any']);
export const TriviaCategorySchema = z.enum([
  'any',
  'general',
  'science',
  'history',
  'geography',
  'entertainment',
  'sports',
  'culture',
]);

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4}$/, 'Room code must be 4 alphanumeric characters');

export const PlayerNameSchema = z
  .string()
  .transform((s) => sanitizeText(s, 18))
  .refine((s) => s.length >= 1 && s.length <= 18, 'Name must be between 1 and 18 characters');

export const AvatarSchema = z.string().min(1).max(8).default('🎮');

export const CreateRoomSchema = z.object({
  playerName: PlayerNameSchema,
  avatar: AvatarSchema.optional(),
  language: LanguageSchema.default('sv'),
  hostIsPlayer: z.boolean().default(true),
  selectedGame: GameTypeSchema.default('trivia'),
});

export const JoinRoomSchema = z.object({
  roomCode: RoomCodeSchema,
  playerName: PlayerNameSchema,
  avatar: AvatarSchema.optional(),
  asSpectator: z.boolean().optional(),
});

export const ReconnectRoomSchema = z.object({
  roomCode: RoomCodeSchema,
  playerId: z.string().uuid(),
  sessionToken: z.string().min(20).max(128),
});

export const UpdateSettingsSchema = z.object({
  roomCode: RoomCodeSchema,
  language: LanguageSchema.optional(),
  selectedGame: GameTypeSchema.optional(),
  tournamentMode: z.boolean().optional(),
  triviaCategory: TriviaCategorySchema.optional(),
  triviaDifficulty: TriviaDifficultySchema.optional(),
  triviaRounds: z.number().int().min(3).max(15).optional(),
  drawRoundsPerPlayer: z.number().int().min(1).max(3).optional(),
});

export const StartGameSchema = z.object({
  roomCode: RoomCodeSchema,
  game: GameTypeSchema.optional(),
});

export const TriviaAnswerSchema = z.object({
  roomCode: RoomCodeSchema,
  optionIndex: z.number().int().min(0).max(3),
});

export const ImposterVoteSchema = z.object({
  roomCode: RoomCodeSchema,
  targetPlayerId: z.string().uuid(),
});

export const RoomActionSchema = z.object({
  roomCode: RoomCodeSchema,
});

export const KickPlayerSchema = z.object({
  roomCode: RoomCodeSchema,
  targetPlayerId: z.string().uuid(),
});

export const DrawPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const DrawStrokeSchema = z.object({
  roomCode: RoomCodeSchema,
  stroke: z.object({
    id: z.string().min(1).max(64),
    points: z.array(DrawPointSchema).min(1).max(200),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    size: z.number().min(1).max(40),
    tool: z.enum(['pen', 'eraser']),
  }),
});

export const DrawGuessSchema = z.object({
  roomCode: RoomCodeSchema,
  text: z
    .string()
    .transform((s) => sanitizeText(s, 60))
    .refine((s) => s.length >= 1, 'Guess cannot be empty'),
});

export const ALLOWED_EMOJIS = ['🎉', '🔥', '😂', '👏', '😱', '❤️', '🤔', '🚀', '👀', '🏆'] as const;

export const ReactionSchema = z.object({
  roomCode: RoomCodeSchema,
  emoji: z.enum(ALLOWED_EMOJIS),
});

export const TriviaQuerySchema = z.object({
  lang: LanguageSchema.default('en'),
  amount: z.coerce.number().int().min(1).max(20).default(8),
  category: TriviaCategorySchema.default('any'),
  difficulty: TriviaDifficultySchema.default('any'),
});

/** Open Trivia DB API validation schema */
export const OpenTdbResponseSchema = z.object({
  response_code: z.number(),
  results: z.array(
    z.object({
      category: z.string(),
      type: z.literal('multiple').or(z.string()),
      difficulty: z.enum(['easy', 'medium', 'hard']),
      question: z.string(),
      correct_answer: z.string(),
      incorrect_answers: z.array(z.string()).min(3),
    })
  ),
});
