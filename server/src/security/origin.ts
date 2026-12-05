import type { IncomingMessage } from 'node:http';
import { allowedOrigins } from '../config.js';

/**
 * Проверка Origin — ключевая защита от CSWSH (Cross-Site WebSocket Hijacking).
 * Браузер не подчиняется Same-Origin Policy для WebSocket, поэтому злоумышленник
 * со стороннего сайта может открыть WSS к нашему серверу, и куки/креды уедут.
 * Решение: явный allow-list Origin. Если Origin не в списке — рвём соединение.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false; // нативные клиенты должны слать свой Origin явно
  return allowedOrigins.includes(origin);
}

export function checkWsOrigin(req: IncomingMessage): boolean {
  return isAllowedOrigin(req.headers.origin);
}
