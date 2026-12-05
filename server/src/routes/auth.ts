import { Router } from 'express';
import argon2 from 'argon2';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query } from '../db/index.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cleanShortText } from '../utils/sanitize.js';
import { authLimiter } from '../security/rateLimit.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefresh,
  hashToken,
  requireAuth,
} from '../security/jwt.js';
import { config } from '../config.js';

export const authRouter = Router();

const RegisterSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(200),
  displayName: z.string().min(1).max(40),
  inviteCode: z.string().min(4).max(64).optional(),
});

const LoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  couple_id: string | null;
}

async function issueTokens(userId: string, coupleId: string | null) {
  // refresh-токен с ротацией: создаём строку, jti = её id, храним только HMAC-хэш.
  const { rows } = await query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, '', now() + ($2 || ' seconds')::interval) RETURNING id`,
    [userId, String(config.JWT_REFRESH_TTL)],
  );
  const jti = rows[0]!.id;
  const refreshToken = signRefreshToken(userId, jti);
  await query('UPDATE refresh_tokens SET token_hash = $1 WHERE id = $2', [hashToken(refreshToken), jti]);
  return {
    accessToken: signAccessToken(userId, coupleId),
    refreshToken,
    expiresIn: config.JWT_ACCESS_TTL,
  };
}

// ── Регистрация ───────────────────────────────────────────────────────────────
authRouter.post(
  '/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { email, password, inviteCode } = parsed.data;
    const displayName = cleanShortText(parsed.data.displayName, 40);

    const exists = await query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (exists.rowCount) return res.status(409).json({ error: 'email already registered' });

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

    let coupleId: string;
    let coupleSalt: string;
    let coupleInvite: string;

    if (inviteCode) {
      // Присоединяемся к существующей паре (макс 2 участника).
      const couple = await query<{ id: string; kdf_salt: string; invite_code: string }>(
        'SELECT id, kdf_salt, invite_code FROM couples WHERE invite_code = $1',
        [inviteCode],
      );
      if (!couple.rowCount) return res.status(404).json({ error: 'invite code not found' });
      coupleId = couple.rows[0]!.id;
      coupleSalt = couple.rows[0]!.kdf_salt;
      coupleInvite = couple.rows[0]!.invite_code;
      const count = await query('SELECT count(*)::int AS n FROM users WHERE couple_id = $1', [coupleId]);
      if ((count.rows[0] as { n: number }).n >= 2) {
        return res.status(409).json({ error: 'couple already has two members' });
      }
    } else {
      // Создаём новую пару: уникальный invite-код + соль для общего E2EE-ключа.
      coupleInvite = crypto.randomBytes(6).toString('base64url');
      coupleSalt = crypto.randomBytes(16).toString('base64');
      const created = await query<{ id: string }>(
        'INSERT INTO couples (invite_code, kdf_salt) VALUES ($1, $2) RETURNING id',
        [coupleInvite, coupleSalt],
      );
      coupleId = created.rows[0]!.id;
    }

    const inserted = await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name, couple_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [email, passwordHash, displayName, coupleId],
    );
    const userId = inserted.rows[0]!.id;

    const tokens = await issueTokens(userId, coupleId);
    res.status(201).json({
      ...tokens,
      user: { id: userId, email, displayName, coupleId },
      // kdfSalt и inviteCode нужны клиенту: соль — для вывода E2EE-ключа из общей
      // кодовой фразы пары; inviteCode — чтобы пригласить партнёра.
      coupleInviteCode: coupleInvite,
      kdfSalt: coupleSalt,
    });
  }),
);

// ── Вход ────────────────────────────────────────────────────────────────────
authRouter.post(
  '/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid credentials' });
    const { email, password } = parsed.data;

    const result = await query<UserRow>(
      'SELECT id, email, password_hash, display_name, couple_id FROM users WHERE email = $1',
      [email],
    );
    const user = result.rows[0];
    // Постоянное время ответа независимо от существования пользователя.
    const hash = user?.password_hash ?? '$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const ok = await argon2.verify(hash, password).catch(() => false);
    if (!user || !ok) return res.status(401).json({ error: 'invalid credentials' });

    const tokens = await issueTokens(user.id, user.couple_id);
    res.json({
      ...tokens,
      user: { id: user.id, email: user.email, displayName: user.display_name, coupleId: user.couple_id },
    });
  }),
);

// ── Обновление токена (с ротацией refresh) ────────────────────────────────────
authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = String(req.body?.refreshToken ?? '');
    let claims;
    try {
      claims = verifyRefresh(token);
    } catch {
      return res.status(401).json({ error: 'invalid refresh token' });
    }
    const row = await query<{ id: string; revoked: boolean; token_hash: string }>(
      'SELECT id, revoked, token_hash FROM refresh_tokens WHERE id = $1 AND expires_at > now()',
      [claims.jti],
    );
    const rec = row.rows[0];
    if (!rec || rec.revoked || rec.token_hash !== hashToken(token)) {
      // Возможная попытка повторного использования — отзываем все токены юзера.
      await query('UPDATE refresh_tokens SET revoked = true WHERE user_id = $1', [claims.sub]);
      return res.status(401).json({ error: 'refresh token rejected' });
    }
    await query('UPDATE refresh_tokens SET revoked = true WHERE id = $1', [claims.jti]);

    const u = await query<{ couple_id: string | null }>('SELECT couple_id FROM users WHERE id = $1', [claims.sub]);
    const tokens = await issueTokens(claims.sub, u.rows[0]?.couple_id ?? null);
    res.json(tokens);
  }),
);

// ── Выход ─────────────────────────────────────────────────────────────────────
authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await query('UPDATE refresh_tokens SET revoked = true WHERE user_id = $1', [req.auth!.sub]);
    res.json({ ok: true });
  }),
);

// ── Текущий пользователь + данные пары ────────────────────────────────────────
authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const u = await query<{
      id: string; email: string; display_name: string; couple_id: string | null;
    }>('SELECT id, email, display_name, couple_id FROM users WHERE id = $1', [req.auth!.sub]);
    const user = u.rows[0];
    if (!user) return res.status(404).json({ error: 'user not found' });

    let couple = null;
    if (user.couple_id) {
      const c = await query<{ invite_code: string; kdf_salt: string; relationship_start_date: string | null }>(
        'SELECT invite_code, kdf_salt, relationship_start_date FROM couples WHERE id = $1',
        [user.couple_id],
      );
      const partner = await query<{ display_name: string; emoji: string | null; label: string | null }>(
        `SELECT u.display_name, m.emoji, m.label
         FROM users u LEFT JOIN moods m ON m.user_id = u.id
         WHERE u.couple_id = $1 AND u.id <> $2 LIMIT 1`,
        [user.couple_id, user.id],
      );
      couple = {
        id: user.couple_id,
        inviteCode: c.rows[0]?.invite_code,
        kdfSalt: c.rows[0]?.kdf_salt,
        relationshipStartDate: c.rows[0]?.relationship_start_date,
        partner: partner.rows[0] ?? null,
      };
    }
    res.json({
      user: { id: user.id, email: user.email, displayName: user.display_name },
      couple,
    });
  }),
);
