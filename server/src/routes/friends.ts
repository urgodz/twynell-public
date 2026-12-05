import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth } from '../security/jwt.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listFriends } from '../services/friends.js';

export const friendsRouter = Router();

const RequestSchema = z.object({ email: z.string().email().max(254) });
const RespondSchema = z.object({ requestId: z.string().uuid(), accept: z.boolean() });

// Список друзей + входящие/исходящие заявки.
friendsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const me = req.auth!.sub;
    const friends = await listFriends(me);
    const incoming = await query(
      `SELECT f.id, u.display_name, u.email FROM friendships f
       JOIN users u ON u.id = f.requester_id
       WHERE f.addressee_id = $1 AND f.status = 'pending'`,
      [me],
    );
    const outgoing = await query(
      `SELECT f.id, u.display_name, u.email FROM friendships f
       JOIN users u ON u.id = f.addressee_id
       WHERE f.requester_id = $1 AND f.status = 'pending'`,
      [me],
    );
    res.json({ friends, incoming: incoming.rows, outgoing: outgoing.rows });
  }),
);

// Отправить заявку в друзья по email.
friendsRouter.post(
  '/request',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid email' });
    const me = req.auth!.sub;

    const target = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [parsed.data.email]);
    const other = target.rows[0];
    if (!other) return res.status(404).json({ error: 'user not found' });
    if (other.id === me) return res.status(400).json({ error: 'cannot friend yourself' });

    // Если встречная заявка уже есть — сразу принимаем (взаимность).
    const reverse = await query(
      `UPDATE friendships SET status = 'accepted'
       WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'`,
      [other.id, me],
    );
    if (reverse.rowCount) return res.json({ status: 'accepted' });

    await query(
      `INSERT INTO friendships (requester_id, addressee_id, status)
       VALUES ($1, $2, 'pending')
       ON CONFLICT (requester_id, addressee_id) DO NOTHING`,
      [me, other.id],
    );
    res.status(201).json({ status: 'pending' });
  }),
);

// Принять/отклонить входящую заявку.
friendsRouter.post(
  '/respond',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = RespondSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'invalid request' });
    const me = req.auth!.sub;
    const { requestId, accept } = parsed.data;

    // Действие доступно только адресату заявки.
    if (accept) {
      const r = await query(
        `UPDATE friendships SET status = 'accepted'
         WHERE id = $1 AND addressee_id = $2 AND status = 'pending'`,
        [requestId, me],
      );
      if (!r.rowCount) return res.status(404).json({ error: 'request not found' });
    } else {
      await query('DELETE FROM friendships WHERE id = $1 AND addressee_id = $2', [requestId, me]);
    }
    res.json({ ok: true });
  }),
);
