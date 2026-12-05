import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

/**
 * Анти-DDoS / анти-перебор на уровне приложения.
 * Ключуем по IP. ВАЖНО: на проде сервер стоит за reverse-proxy (nginx/Cloudflare),
 * поэтому в index.ts вызываем app.set('trust proxy', ...) для корректного req.ip.
 *
 * Для серьёзного объёма трафика дополните это сетевыми мерами:
 *   - Cloudflare/WAF перед сервером,
 *   - fail2ban по логам (см. README, раздел безопасности).
 */
export const generalLimiter = rateLimit({
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  max: config.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too many requests' },
});

// Жёсткий лимит на аутентификацию — защита от brute-force паролей.
export const authLimiter = rateLimit({
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  max: config.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  // Считаем только неуспешные попытки (успешный логин не штрафуем).
  skipSuccessfulRequests: true,
  message: { error: 'too many auth attempts, slow down' },
});

// Лимит на загрузку фото — защита от заполнения хранилища.
export const uploadLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too many uploads' },
});
