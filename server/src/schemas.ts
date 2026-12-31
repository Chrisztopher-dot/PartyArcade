import { z } from 'zod';

/** Strip ASCII control chars & Unicode BiDi/zero-width spoofing chars, collapse whitespace, trim, and cap length. */
export function sanitizeText(input: string, maxLength: number): string {
  return input
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export const LanguageSchema = z.enum(['sv', 'en']);
export const GameTypeSchema = z.enum(['trivia', 'imposter', 'draw', 'likely', 'duel', 'c4', 'bomb', 'bluff']);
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

export const AvatarSchema = z
  .string()
  .transform((s) => sanitizeText(s, 8))
  .refine((s) => s.length >= 1 && s.length <= 8, 'Invalid avatar')
  .default('🎮');

export const CreateRoomSchema = z.object({
  playerName: PlayerNameSchema,
  avatar: AvatarSchema.optional(),
  language: LanguageSchema.default('en'),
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

export const CustomWordsSchema = z
  .array(
    z
      .string()
      .transform((s) => sanitizeText(s, 32))
      .refine((s) => s.length >= 2, 'Word too short')
  )
  .max(60);

export const UpdateSettingsSchema = z.object({
  roomCode: RoomCodeSchema,
  language: LanguageSchema.optional(),
  selectedGame: GameTypeSchema.optional(),
  tournamentMode: z.boolean().optional(),
  triviaCategory: TriviaCategorySchema.optional(),
  triviaDifficulty: TriviaDifficultySchema.optional(),
  triviaRounds: z.number().int().min(3).max(15).optional(),
  triviaSeconds: z.number().int().min(10).max(30).optional(),
  imposterDiscussSeconds: z.number().int().min(30).max(180).optional(),
  imposterCount: z.union([z.literal(1), z.literal(2)]).optional(),
  drawRoundsPerPlayer: z.number().int().min(1).max(3).optional(),
  drawSeconds: z.number().int().min(30).max(120).optional(),
  likelyRounds: z.number().int().min(3).max(12).optional(),
  bluffRounds: z.number().int().min(3).max(10).optional(),
  customWords: CustomWordsSchema.optional(),
  clearCustomTrivia: z.boolean().optional(),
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

export const DuelTapSchema = z.object({
  roomCode: RoomCodeSchema,
  clientElapsedMs: z.number().min(0).max(10_000).optional(),
});

export const C4MoveSchema = z.object({
  roomCode: RoomCodeSchema,
  col: z.number().int().min(0).max(6),
});

export const BombSubmitSchema = z.object({
  roomCode: RoomCodeSchema,
  word: z
    .string()
    .transform((s) => sanitizeText(s, 32))
    .refine((s) => s.length >= 1 && s.length <= 28, 'Word must be between 1 and 28 characters'),
});

export const BluffSubmitSchema = z.object({
  roomCode: RoomCodeSchema,
  text: z
    .string()
    .transform((s) => sanitizeText(s, 48))
    .refine((s) => s.length >= 1 && s.length <= 48, 'Bluff must be between 1 and 48 characters'),
});

export const BluffVoteSchema = z.object({
  roomCode: RoomCodeSchema,
  optionId: z.string().min(1).max(40),
});

export const RoomActionSchema = z.object({
  roomCode: RoomCodeSchema,
});

export const ImposterStartVotingSchema = z.object({
  roomCode: RoomCodeSchema,
  force: z.boolean().optional(),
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
    tool: z.enum(['pen', 'eraser', 'fill']),
  }),
});

export const DrawPreviewSchema = z.object({
  roomCode: RoomCodeSchema,
  from: DrawPointSchema,
  to: DrawPointSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  size: z.number().min(1).max(40),
  tool: z.enum(['pen', 'eraser']),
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

export const HostAuthFields = {
  playerId: z.string().uuid().optional(),
  sessionToken: z.string().min(20).max(128).optional(),
};

export const GeneratePackSchema = z.object({
  topic: z
    .string()
    .transform((s) => sanitizeText(s, 80))
    .refine((s) => s.length >= 2, 'Topic must be at least 2 characters'),
  language: LanguageSchema.default('en'),
  kind: z.enum(['trivia', 'imposter', 'draw']).default('draw'),
  amount: z.coerce.number().int().min(3).max(20).default(10),
  roomCode: RoomCodeSchema,
  ...HostAuthFields,
});

export const PresetPackSchema = z.object({
  presetId: z.string().min(2).max(32).regex(/^[a-z0-9_-]+$/i),
  language: LanguageSchema.default('en'),
  kind: z.enum(['trivia', 'imposter', 'draw']).default('draw'),
  amount: z.coerce.number().int().min(3).max(20).default(12),
  roomCode: RoomCodeSchema.optional(),
  ...HostAuthFields,
});

export const ShareCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, 'Share code must be 6 alphanumeric characters');

export const SharedTriviaQuestionSchema = z.object({
  category: z
    .string()
    .transform((s) => sanitizeText(s, 40) || 'general')
    .default('general'),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  question: z
    .string()
    .transform((s) => sanitizeText(s, 240))
    .refine((s) => s.length >= 4, 'Question too short'),
  options: z
    .array(
      z
        .string()
        .transform((s) => sanitizeText(s, 100))
        .refine((s) => s.length >= 1, 'Option cannot be empty')
    )
    .length(4),
  correctIndex: z.number().int().min(0).max(3),
});

export const SharePackSchema = z
  .object({
    title: z
      .string()
      .transform((s) => sanitizeText(s, 60))
      .optional(),
    language: LanguageSchema.default('en'),
    kind: z.enum(['trivia', 'imposter', 'draw']).default('draw'),
    words: CustomWordsSchema.optional(),
    questions: z.array(SharedTriviaQuestionSchema).max(20).optional(),
  })
  .refine(
    (data) =>
      data.kind === 'trivia'
        ? Boolean(data.questions && data.questions.length > 0)
        : Boolean(data.words && data.words.length > 0),
    'Pack must include matching words or trivia questions for its kind'
  );

export const CreateSharePackRequestSchema = SharePackSchema.and(
  z.object({
    roomCode: RoomCodeSchema,
    ...HostAuthFields,
  })
);

export const ApplySharedPackSchema = z.object({
  roomCode: RoomCodeSchema,
  ...HostAuthFields,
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
