import helmet from 'helmet';
import type { RequestHandler } from 'express';
import { allowedOrigins } from '../config.js';

/**
 * Заголовки безопасности HTTP. Применяются ко всем ответам сервера.
 *
 * Защита от XSS строится в три слоя:
 *   1) CSP (здесь) — ограничивает источники скриптов/стилей/коннектов.
 *   2) Санитизация ввода (см. utils/sanitize.ts) — на бэкенде.
 *   3) React по умолчанию экранирует вывод — на фронте.
 *
 * frame-ancestors 'none' запрещает встраивать НАШ origin в чужие iframe
 * (защита от clickjacking). Изолированный WebRTC-iframe живёт ВНУТРИ нашего
 * приложения и грузится с того же origin — это разрешено его собственной CSP.
 */
export function httpSecurity(): RequestHandler[] {
  return [
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"], // Tailwind inline styles
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:'],
          // WSS-сигналинг + сам origin. WebRTC-медиа идёт мимо CSP (через TURN).
          connectSrc: ["'self'", ...allowedOrigins.map((o) => o.replace(/^http/, 'ws'))],
          frameSrc: ["'self'"],         // разрешаем наш собственный sandbox-iframe
          frameAncestors: ["'none'"],   // нас нельзя встроить наружу
          formAction: ["'self'"],
          upgradeInsecureRequests: [],
        },
      },
      // HSTS: только HTTPS, на год, включая поддомены.
      hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: true },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
    // Permissions-Policy: камера/микрофон только для нашего origin, гео запрещено.
    (_req, res, next) => {
      res.setHeader(
        'Permissions-Policy',
        'camera=(self), microphone=(self), geolocation=(), browsing-topics=()',
      );
      next();
    },
  ];
}
