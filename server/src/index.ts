import http from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { Server } from 'socket.io';
import { config } from './config.js';
import { listThemePackPresets } from './data/themePacks.js';
import { logger } from './logger.js';
import { redisStore } from './redisClient.js';
import { roomManager } from './roomManager.js';
import {
  ApplySharedPackSchema,
  CreateSharePackRequestSchema,
  GeneratePackSchema,
  LanguageSchema,
  PresetPackSchema,
  RoomCodeSchema,
  ShareCodeSchema,
  TriviaQuerySchema,
} from './schemas.js';
import { getContentStatus } from './services/contentPackService.js';
import {
  applySharedPackToRoom,
  createSharedPack,
  generateThemedPack,
  getSharedPack,
  loadPresetPack,
} from './services/customPackService.js';
import { captureServerException, initServerSentry } from './services/sentry.js';
import { fetchTriviaQuestions } from './services/triviaService.js';
import { clearAllTimers, registerSocketHandlers } from './socketHandlers/index.js';

const { isProd, port: PORT, corsOrigins: CORS_ORIGINS } = config;
initServerSentry();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxyHops);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  })
);
const allowAllOrigins = !isProd && CORS_ORIGINS.includes('*');

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow same-origin / healthchecks, dev wildcard, and explicitly configured origins only
      if (!origin || allowAllOrigins || CORS_ORIGINS.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Player-Id'],
  })
);
app.use(express.json({ limit: '64kb' }));
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req: http.IncomingMessage) {
        const rawUrl = req.url ?? '';
        const safeUrl = rawUrl
          .replace(/(\/api\/rooms\/)[A-Za-z0-9]{4}\b/gi, '$1[ROOM]')
          .replace(/(\/api\/packs\/share\/)[A-Za-z0-9]{6}\b/gi, '$1[CODE]');
        return { method: req.method, url: safeUrl };
      },
    },
    autoLogging: {
      ignore: (req: http.IncomingMessage) => req.url === '/health',
    },
  })
);

function extractHostAuth(
  req: express.Request,
  body: { playerId?: string; sessionToken?: string }
): { playerId?: string; sessionToken?: string } {
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
  const headerPlayerId =
    typeof req.headers['x-player-id'] === 'string' ? req.headers['x-player-id'].trim() : undefined;
  return {
    playerId: headerPlayerId || body.playerId,
    sessionToken: bearerToken || body.sessionToken,
  };
}

const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down.' },
});

// Strict limiter specifically for LLM pack generation to protect free-tier API quotas
const generatePackLimiter = rateLimit({
  windowMs: config.llmRateLimitWindowMs,
  max: config.llmRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    ok: false,
    error: 'RATE_LIMITED',
    message: 'Too many AI pack requests. Please wait before generating another pack.',
  },
});

const sharePackWriteLimiter = rateLimit({
  windowMs: 10 * 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'RATE_LIMITED' },
});

// Prevent intermediate proxy caching on dynamic API & health endpoints
app.use((req, res, next) => {
  if (req.path === '/health' || req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// ---------------- Health & Observability ----------------
app.get('/health', async (_req, res) => {
  const redisStatus = redisStore.getStatus();
  const payload: Record<string, unknown> = {
    status: 'ok',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    redis: isProd ? { connected: redisStatus.connected } : redisStatus,
  };
  if (!isProd) {
    payload.activeRooms = await roomManager.countActiveRooms();
  }
  res.status(200).json(payload);
});

// ---------------- REST API ----------------
app.get('/api/content/status', apiLimiter, async (_req, res) => {
  const status = await getContentStatus();
  res.json(status);
});

app.get('/api/packs/presets', apiLimiter, (req, res) => {
  const langParsed = LanguageSchema.safeParse(req.query.lang ?? 'en');
  const language = langParsed.success ? langParsed.data : 'en';
  res.json({ ok: true, language, presets: listThemePackPresets(language) });
});

app.post('/api/packs/preset', apiLimiter, async (req, res) => {
  const parsed = PresetPackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid preset request',
      ...(isProd ? {} : { details: parsed.error.issues }),
    });
    return;
  }
  if (parsed.data.roomCode) {
    const authCreds = extractHostAuth(req, parsed.data);
    const auth = await roomManager.verifyHostSession(
      parsed.data.roomCode,
      authCreds.playerId,
      authCreds.sessionToken
    );
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }
    const targetRoom = await roomManager.getRoom(parsed.data.roomCode);
    if (targetRoom?.phase === 'playing') {
      res.status(409).json({ ok: false, error: 'GAME_IN_PROGRESS' });
      return;
    }
  }
  const result = await loadPresetPack(parsed.data);
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/packs/generate', generatePackLimiter, async (req, res) => {
  const parsed = GeneratePackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid pack request',
      ...(isProd ? {} : { details: parsed.error.issues }),
    });
    return;
  }
  const authCreds = extractHostAuth(req, parsed.data);
  const auth = await roomManager.verifyHostSession(
    parsed.data.roomCode,
    authCreds.playerId,
    authCreds.sessionToken
  );
  if (!auth.ok) {
    res.status(auth.status).json({ ok: false, error: auth.error });
    return;
  }
  const targetRoom = await roomManager.getRoom(parsed.data.roomCode);
  if (targetRoom?.phase === 'playing') {
    res.status(409).json({ ok: false, error: 'GAME_IN_PROGRESS' });
    return;
  }
  const result = await generateThemedPack(parsed.data);
  if (!result.ok) {
    const status =
      result.error === 'LLM_NOT_CONFIGURED'
        ? 503
        : result.error === 'RATE_LIMITED'
          ? 429
          : result.error === 'INVALID_TOPIC'
            ? 400
            : 502;
    res.status(status).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/packs/share', sharePackWriteLimiter, async (req, res) => {
  const parsed = CreateSharePackRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'INVALID_PACK',
      ...(isProd ? {} : { details: parsed.error.issues }),
    });
    return;
  }
  const authCreds = extractHostAuth(req, parsed.data);
  const auth = await roomManager.verifyHostSession(
    parsed.data.roomCode,
    authCreds.playerId,
    authCreds.sessionToken
  );
  if (!auth.ok) {
    res.status(auth.status).json({ ok: false, error: auth.error });
    return;
  }
  const stored = await createSharedPack(parsed.data);
  res.status(201).json({ ok: true, code: stored.code, expiresInSeconds: stored.expiresInSeconds, pack: stored });
});

app.get('/api/packs/share/:code', apiLimiter, async (req, res) => {
  const parsed = ShareCodeSchema.safeParse(req.params.code);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'INVALID_SHARE_CODE' });
    return;
  }
  const pack = await getSharedPack(parsed.data);
  if (!pack) {
    res.status(404).json({ ok: false, error: 'PACK_NOT_FOUND' });
    return;
  }
  res.json({ ok: true, pack });
});

app.post('/api/packs/share/:code/apply', apiLimiter, async (req, res) => {
  const codeParsed = ShareCodeSchema.safeParse(req.params.code);
  if (!codeParsed.success) {
    res.status(400).json({ ok: false, error: 'INVALID_SHARE_CODE' });
    return;
  }
  const bodyParsed = ApplySharedPackSchema.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({
      ok: false,
      error: 'INVALID_PAYLOAD',
      ...(isProd ? {} : { details: bodyParsed.error.issues }),
    });
    return;
  }
  const authCreds = extractHostAuth(req, bodyParsed.data);
  const auth = await roomManager.verifyHostSession(
    bodyParsed.data.roomCode,
    authCreds.playerId,
    authCreds.sessionToken
  );
  if (!auth.ok) {
    res.status(auth.status).json({ ok: false, error: auth.error });
    return;
  }
  const targetRoom = await roomManager.getRoom(bodyParsed.data.roomCode);
  if (targetRoom?.phase === 'playing') {
    res.status(409).json({ ok: false, error: 'GAME_IN_PROGRESS' });
    return;
  }
  const previewPack = await getSharedPack(codeParsed.data);
  if (!previewPack) {
    res.status(404).json({ ok: false, error: 'PACK_NOT_FOUND' });
    return;
  }
  if (targetRoom && previewPack.language !== targetRoom.settings.language) {
    res.status(409).json({ ok: false, error: 'LANGUAGE_MISMATCH' });
    return;
  }
  const pack = await applySharedPackToRoom(codeParsed.data, bodyParsed.data.roomCode);
  if (!pack) {
    res.status(404).json({ ok: false, error: 'PACK_NOT_FOUND' });
    return;
  }
  res.json({ ok: true, pack });
});

app.get('/api/trivia', apiLimiter, async (req, res) => {
  const parsed = TriviaQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid query parameters',
      ...(isProd ? {} : { details: parsed.error.issues }),
    });
    return;
  }
  const { lang, amount, category, difficulty } = parsed.data;
  const result = await fetchTriviaQuestions(lang, amount, category, difficulty);
  res.json({
    language: lang,
    source: result.source,
    count: result.questions.length,
    questions: result.questions,
  });
});

app.get('/api/rooms/:code', apiLimiter, async (req, res) => {
  const parsed = RoomCodeSchema.safeParse(req.params.code);
  if (!parsed.success) {
    res.status(400).json({ exists: false, error: 'INVALID_CODE' });
    return;
  }
  const room = await roomManager.getRoom(parsed.data);
  if (!room) {
    res.status(404).json({ exists: false });
    return;
  }
  const activePlayers = room.players.filter((p) => !p.isSpectator).length;
  res.json({
    exists: true,
    code: room.code,
    phase: room.phase,
    language: room.settings.language,
    selectedGame: room.selectedGame,
    activePlayers,
    maxPlayers: room.settings.maxPlayers,
    willSpectate: room.phase !== 'lobby' || activePlayers >= room.settings.maxPlayers,
  });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler — preserve 4xx client errors (malformed JSON, oversized payload) and never leak stacks
app.use(
  (
    err: Error & { status?: number; statusCode?: number; type?: string },
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const status = err.statusCode ?? err.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const code =
        status === 413
          ? 'PAYLOAD_TOO_LARGE'
          : err.type === 'entity.parse.failed'
            ? 'INVALID_JSON'
            : 'BAD_REQUEST';
      res.status(status).json({ ok: false, error: code });
      return;
    }
    logger.error({ errName: err.name, errMsg: isProd ? 'internal_error' : err.message }, 'Unhandled Express error');
    void captureServerException(err, { source: 'express', method: req.method, path: req.path });
    res.status(500).json({ error: 'Internal server error' });
  }
);

// ---------------- Bootstrap ----------------
async function start(): Promise<void> {
  await redisStore.init(config.redisUrl);

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: allowAllOrigins ? true : CORS_ORIGINS,
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin || allowAllOrigins || CORS_ORIGINS.includes(origin)) {
        callback(null, true);
        return;
      }
      logger.warn({ origin }, 'Blocked disallowed Socket.io WebSocket origin');
      callback('Origin not allowed', false);
    },
    maxHttpBufferSize: 100_000, // 100 KB hard cap to mitigate payload DoS
    pingInterval: 20_000,
    pingTimeout: 25_000,
  });

  const adapterClients = redisStore.getAdapterClients();
  if (adapterClients) {
    io.adapter(createAdapter(adapterClients.pubClient, adapterClients.subClient));
    logger.info('Socket.io Redis adapter attached');
  } else {
    logger.info('Socket.io running with default in-memory adapter');
  }

  registerSocketHandlers(io);

  server.listen(PORT, () => {
    logger.info(
      { port: PORT, storeMode: redisStore.getMode(), corsOrigins: CORS_ORIGINS },
      'PartyArcade server listening'
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown initiated');
    clearAllTimers();
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    forceTimer.unref();
    io.close(async () => {
      await redisStore.close();
      logger.info('Shutdown complete');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
