import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config.js';

export interface AccessClaims {
  sub: string;        // userId
  coupleId: string | null;
  type: 'access';
}
export interface RefreshClaims {
  sub: string;
  jti: string;        // id записи refresh_tokens (для отзыва)
  type: 'refresh';
}

export function signAccessToken(userId: string, coupleId: string | null): string {
  const payload: AccessClaims = { sub: userId, coupleId, type: 'access' };
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    expiresIn: config.JWT_ACCESS_TTL,
    issuer: '2date',
    audience: '2date-app',
  });
}

export function signRefreshToken(userId: string, jti: string): string {
  const payload: RefreshClaims = { sub: userId, jti, type: 'refresh' };
  return jwt.sign(payload, config.JWT_REFRESH_SECRET, {
    expiresIn: config.JWT_REFRESH_TTL,
    issuer: '2date',
    audience: '2date-app',
  });
}

export function verifyAccess(token: string): AccessClaims {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
    issuer: '2date',
    audience: '2date-app',
  }) as AccessClaims;
  if (decoded.type !== 'access') throw new Error('wrong token type');
  return decoded;
}

export function verifyRefresh(token: string): RefreshClaims {
  const decoded = jwt.verify(token, config.JWT_REFRESH_SECRET, {
    issuer: '2date',
    audience: '2date-app',
  }) as RefreshClaims;
  if (decoded.type !== 'refresh') throw new Error('wrong token type');
  return decoded;
}

/** HMAC-хэш refresh-токена для хранения в БД (никогда не храним сам токен). */
export function hashToken(token: string): string {
  return crypto.createHmac('sha256', config.JWT_REFRESH_SECRET).update(token).digest('hex');
}

// Расширяем Express.Request типобезопасно.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AccessClaims;
    }
  }
}

/** Middleware: требует валидный access-токен в заголовке Authorization: Bearer. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'missing bearer token' });
    return;
  }
  try {
    req.auth = verifyAccess(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: 'invalid or expired token' });
  }
}
