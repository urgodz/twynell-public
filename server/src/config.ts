import 'dotenv/config';
import { z } from 'zod';

/**
 * Валидация окружения на старте. Если секрет не задан/слаб — процесс падает сразу,
 * а не в рантайме на проде. "Fail fast" — часть модели безопасности.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PUBLIC_HOST: z.string().min(1),
  ALLOWED_ORIGINS: z.string().min(1),

  TLS_CERT_PATH: z.string().min(1),
  TLS_KEY_PATH: z.string().min(1),
  HTTPS_PORT: z.coerce.number().int().positive().default(8443),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET должен быть ≥32 символов'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET должен быть ≥32 символов'),
  JWT_ACCESS_TTL: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_TTL: z.coerce.number().int().positive().default(2592000),

  POSTGRES_HOST: z.string().default('postgres'),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string(),
  POSTGRES_USER: z.string(),
  POSTGRES_PASSWORD: z.string(),

  MINIO_ENDPOINT: z.string().default('minio'),
  MINIO_PORT: z.coerce.number().int().default(9000),
  // ВНИМАНИЕ: z.coerce.boolean('false') === true (непустая строка), поэтому
  // парсим явно строкой 'true'/'false'.
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  MINIO_ROOT_USER: z.string(),
  MINIO_ROOT_PASSWORD: z.string(),
  MINIO_BUCKET: z.string().default('photos'),

  TURN_PUBLIC_IP: z.string().min(1),
  TURN_REALM: z.string().default('example.com'),
  TURN_PORT: z.coerce.number().int().default(3478),
  TURN_TLS_PORT: z.coerce.number().int().default(5349),
  TURN_STATIC_AUTH_SECRET: z.string().min(16),
  TURN_CRED_TTL: z.coerce.number().int().default(3600),
  // STUN нужен ТОЛЬКО для опционального прямого P2P (режим allow_direct).
  // В relay-режиме (по умолчанию) STUN не используется — IP не определяется.
  STUN_URL: z.string().default(''),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().default(120),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().default(10),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('❌ Некорректное окружение:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
export const allowedOrigins = config.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
export const isProd = config.NODE_ENV === 'production';
