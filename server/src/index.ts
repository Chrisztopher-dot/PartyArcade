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
  GeneratePackSchema,
  LanguageSchema,
  PresetPackSchema,
  RoomCodeSchema,
  ShareCodeSchema,
  SharePackSchema,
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
import { registerSocketHandlers } from './socketHandlers/index.js';

const { isProd, port: PORT, corsOrigins: CORS_ORIGINS } = config;
initServerSentry();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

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
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow same-origin / healthchecks and explicitly configured origins only
      if (!origin || CORS_ORIGINS.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
  })
);
app.use(express.json({ limit: '64kb' }));
app.use(
  pinoHttp({
    logger,
    autoLogging: {
      ignore: (req: http.IncomingMessage) => req.url === '/health',
    },
  })
);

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
  const langParsed = LanguageSchema.safeParse(req.query.lang ?? 'sv');
  const language = langParsed.success ? langParsed.data : 'sv';
  res.json({ ok: true, language, presets: listThemePackPresets(language) });
});

app.post('/api/packs/preset', apiLimiter, async (req, res) => {
  const parsed = PresetPackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid preset request', details: parsed.error.issues });
    return;
  }
  if (parsed.data.roomCode) {
    const auth = await roomManager.verifyHostSession(
      parsed.data.roomCode,
      parsed.data.playerId,
      parsed.data.sessionToken
    );
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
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
    res.status(400).json({ ok: false, error: 'Invalid pack request', details: parsed.error.issues });
    return;
  }
  if (parsed.data.roomCode) {
    const auth = await roomManager.verifyHostSession(
      parsed.data.roomCode,
      parsed.data.playerId,
      parsed.data.sessionToken
    );
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }
  }
  const result = await generateThemedPack(parsed.data);
  if (!result.ok) {
    const status = result.error === 'LLM_NOT_CONFIGURED' ? 503 : 502;
    res.status(status).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/packs/share', sharePackWriteLimiter, async (req, res) => {
  const parsed = SharePackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'INVALID_PACK', details: parsed.error.issues });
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
  const bodyParsed = ApplySharedPackSchema.safeParse(req.body);
  if (!codeParsed.success || !bodyParsed.success) {
    res.status(400).json({ ok: false, error: 'INVALID_SHARE_CODE' });
    return;
  }
  const auth = await roomManager.verifyHostSession(
    bodyParsed.data.roomCode,
    bodyParsed.data.playerId,
    bodyParsed.data.sessionToken
  );
  if (!auth.ok) {
    res.status(auth.status).json({ ok: false, error: auth.error });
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
    res.status(400).json({ error: 'Invalid query parameters', details: parsed.error.issues });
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

// Global error handler — never leak stack traces or internal errors to clients
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ errName: err.name, errMsg: isProd ? 'internal_error' : err.message }, 'Unhandled Express error');
  void captureServerException(err, { source: 'express', method: req.method, path: req.path });
  res.status(500).json({ error: 'Internal server error' });
});

// ---------------- Bootstrap ----------------
async function start(): Promise<void> {
  await redisStore.init(config.redisUrl);

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: CORS_ORIGINS,
      credentials: true,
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

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    io.close();
    server.close(async () => {
      await redisStore.close();
      logger.info('Shutdown complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
