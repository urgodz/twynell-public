import { Router } from 'express';
import { requireAuth } from '../security/jwt.js';
import { generateTurnConfig } from '../security/turnCredentials.js';

export const turnRouter = Router();

/**
 * Выдаёт эфемерную TURN-конфигурацию для RTCPeerConnection.
 * Только для аутентифицированных пользователей. Возвращает iceTransportPolicy:'relay'
 * и ТОЛЬКО TURN-серверы (без STUN) — клиент обязан использовать как есть.
 */
turnRouter.get('/config', requireAuth, (req, res) => {
  res.json(generateTurnConfig(req.auth!.sub));
});
