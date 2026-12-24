import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const level = process.env.LOG_LEVEL || (isDev ? 'debug' : 'info');

export const logger = pino({
  level,
  base: { service: 'partyarcade-server' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]',
      'LLM_API_KEY',
      'SENTRY_DSN',
      'REDIS_URL',
      '*.password',
      '*.token',
      '*.sessionToken',
      '*.apiKey',
      '*.secret',
      '*.redisUrl',
    ],
    censor: '[REDACTED]',
  },
  ...(isDev && process.env.PINO_PRETTY !== 'false'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});
