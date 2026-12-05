import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth } from '../security/jwt.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cleanShortText } from '../utils/sanitize.js';

export const moodRouter = Router();

const MoodSchema = z.object({
  emoji: z.string().min(1).max(16),
  label: z.string().max(60).optional(),
});

/** Текущие настроения обоих партнёров пары. */
moodRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth!.coupleId) return res.json({ moods: [] });
    const rows = await query<{ user_id: string; display_name: string; emoji: string; label: string | null; updated_at: string }>(
      `SELECT u.id AS user_id, u.display_name, m.emoji, m.label, m.updated_at
       FROM users u JOIN moods m ON m.user_id = u.id
       WHERE u.couple_id = $1`,
      [req.auth!.coupleId],
    );
    res.json({ moods: rows.rows });
  }),
);

/** Установить своё настроение (REST-дублёр WS-события moodUpdate). */
moodRouter.put(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = MoodSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid mood' });
    const emoji = cleanShortText(parsed.data.emoji, 16);
    const label = cleanShortText(parsed.data.label ?? '', 60);
    await query(
      `INSERT INTO moods (user_id, emoji, label, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id) DO UPDATE SET emoji = $2, label = $3, updated_at = now()`,
      [req.auth!.sub, emoji, label],
    );
    res.json({ emoji, label });
  }),
);
