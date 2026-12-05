import express from 'express';
import cors from 'cors';
import https from 'node:https';
import fs from 'node:fs';
import pinoHttp from 'pino-http';
import { config, allowedOrigins, isProd } from './config.js';
import { logger } from './logger.js';
import { httpSecurity } from './security/httpSecurity.js';
import { generalLimiter } from './security/rateLimit.js';
import { isAllowedOrigin } from './security/origin.js';
import { pingDb } from './db/index.js';
import { ensureBucket } from './storage/minio.js';
import { attachSignaling } from './ws/signaling.js';
import { authRouter } from './routes/auth.js';
import { turnRouter } from './routes/turn.js';
import { photosRouter } from './routes/photos.js';
import { moodRouter } from './routes/mood.js';
import { relationshipRouter } from './routes/relationship.js';
import { messagesRouter } from './routes/messages.js';
import { friendsRouter } from './routes/friends.js';
import { roomsRouter } from './routes/rooms.js';

async function main(): Promise<void> {
  await pingDb();
  await ensureBucket();

  const app = express();

  // За reverse-proxy (nginx/Cloudflare) — доверяем первому прокси для корректного req.ip.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Заголовки безопасности (CSP/HSTS/Permissions-Policy) — раньше всего.
  app.use(httpSecurity());

  // CORS со строгим allow-list (тот же список, что и Origin для WSS).
  app.use(
    cors({
      origin: (origin, cb) => {
        // Запросы без Origin (curl/мобильные) допускаем; браузерные — только из списка.
        if (!origin || isAllowedOrigin(origin)) return cb(null, true);
        cb(new Error('origin not allowed'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(express.json({ limit: '256kb' }));
  app.use(pinoHttp({ logger }));
  app.use(generalLimiter);

  app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

  app.use('/api/auth', authRouter);
  app.use('/api/turn', turnRouter);
  app.use('/api/photos', photosRouter);
  app.use('/api/mood', moodRouter);
  app.use('/api/relationship', relationshipRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/friends', friendsRouter);
  app.use('/api/rooms', roomsRouter);

  // Единый error-handler: не утекаем стектрейсы наружу.
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error({ err }, 'unhandled route error');
    if (err.message === 'origin not allowed') return res.status(403).json({ error: 'forbidden origin' });
    res.status(500).json({ error: 'internal error' });
  });

  // HTTPS-сервер (в проде TLS часто терминируется на nginx; здесь — для self-host).
  const server = https.createServer(
    {
      cert: fs.readFileSync(config.TLS_CERT_PATH),
      key: fs.readFileSync(config.TLS_KEY_PATH),
      minVersion: 'TLSv1.2',
    },
    app,
  );

  // WSS-сигналинг разделяет порт с HTTPS (Origin + JWT проверяются на upgrade).
  attachSignaling(server);

  server.listen(config.HTTPS_PORT, () => {
    logger.info(
      { port: config.HTTPS_PORT, origins: allowedOrigins, prod: isProd },
      '🚀 Twynell server listening (HTTPS + WSS)',
    );
  });

  const shutdown = async () => {
    logger.info('shutting down...');
    server.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.error({ err }, 'fatal startup error');
  process.exit(1);
});
