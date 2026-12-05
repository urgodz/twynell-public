import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth } from '../security/jwt.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const messagesRouter = Router();

/**
 * Хранилище истории мессенджера. Сервер хранит ТОЛЬКО шифротекст (E2EE):
 * ciphertext + iv приходят уже зашифрованными общим ключом пары. Сервер не
 * способен прочитать содержимое. Доставка в реальном времени — push + дозагрузка.
 */
const PostSchema = z.object({
  ciphertext: z.string().min(1).max(64 * 1024),
  iv: z.string().min(1).max(64),
  kind: z.enum(['text', 'image']).default('text'),
});

messagesRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    if (!coupleId) return res.json({ messages: [] });
    const before = typeof req.query.before === 'string' ? req.query.before : null;
    const rows = await query<{
      id: string; sender_id: string; ciphertext: string; iv: string; kind: string; created_at: string;
    }>(
      `SELECT id, sender_id, ciphertext, iv, kind, created_at
       FROM messages
       WHERE couple_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2)
       ORDER BY created_at DESC LIMIT 50`,
      [coupleId, before],
    );
    res.json({
      messages: rows.rows.map((m) => ({
        id: m.id,
        senderId: m.sender_id,
        ciphertext: m.ciphertext,
        iv: m.iv,
        kind: m.kind,
        createdAt: m.created_at,
      })),
    });
  }),
);

messagesRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    if (!coupleId) return res.status(400).json({ error: 'no couple' });
    const parsed = PostSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid message' });
    const { ciphertext, iv, kind } = parsed.data;
    const inserted = await query<{ id: string; created_at: string }>(
      `INSERT INTO messages (couple_id, sender_id, ciphertext, iv, kind)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
      [coupleId, req.auth!.sub, ciphertext, iv, kind],
    );
    // TODO(push): здесь дёрнуть FCM/APNS партнёру (см. README, раздел push).
    res.status(201).json({ id: inserted.rows[0]!.id, createdAt: inserted.rows[0]!.created_at });
  }),
);
