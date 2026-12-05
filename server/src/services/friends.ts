import { query } from '../db/index.js';

/** Приняты ли A и B в друзья (в любом направлении). */
export async function areFriends(a: string, b: string): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM friendships
     WHERE status = 'accepted'
       AND ((requester_id = $1 AND addressee_id = $2)
         OR (requester_id = $2 AND addressee_id = $1))
     LIMIT 1`,
    [a, b],
  );
  return r.rowCount! > 0;
}

export interface FriendRow { id: string; display_name: string; email: string; }

/** Список принятых друзей пользователя. */
export async function listFriends(userId: string): Promise<FriendRow[]> {
  const r = await query<FriendRow>(
    `SELECT u.id, u.display_name, u.email
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
     WHERE f.status = 'accepted' AND ($1 IN (f.requester_id, f.addressee_id))`,
    [userId],
  );
  return r.rows;
}
