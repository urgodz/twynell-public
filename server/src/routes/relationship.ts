import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth } from '../security/jwt.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const relationshipRouter = Router();

const DateSchema = z.object({
  // ISO yyyy-mm-dd
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

relationshipRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth!.coupleId) return res.status(400).json({ error: 'no couple' });
    const c = await query<{ relationship_start_date: string | null }>(
      'SELECT relationship_start_date FROM couples WHERE id = $1',
      [req.auth!.coupleId],
    );
    res.json({ startDate: c.rows[0]?.relationship_start_date ?? null });
  }),
);

// Редактировать дату может любой участник пары (для «только владелец» — добавьте
// поле owner_id в couples и проверку req.auth.sub === owner_id).
relationshipRouter.put(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth!.coupleId) return res.status(400).json({ error: 'no couple' });
    const parsed = DateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid date (yyyy-mm-dd)' });
    await query('UPDATE couples SET relationship_start_date = $1 WHERE id = $2', [
      parsed.data.startDate,
      req.auth!.coupleId,
    ]);
    res.json({ startDate: parsed.data.startDate });
  }),
);
