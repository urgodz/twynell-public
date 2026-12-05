import argon2 from 'argon2';
import crypto from 'node:crypto';
import { query } from '../db/index.js';

export interface RoomRow { owner_id: string; allow_direct: boolean; }

/** Генерирует код из n цифр (4–6). */
export function generateCode(digits = 6): string {
  const max = 10 ** digits;
  return String(crypto.randomInt(0, max)).padStart(digits, '0');
}

/** Создаёт/пересоздаёт комнату пользователя, возвращает новый код (один раз). */
export async function upsertRoom(ownerId: string, allowDirect = false): Promise<string> {
  const code = generateCode(6);
  const codeHash = await argon2.hash(code, { type: argon2.argon2id });
  await query(
    `INSERT INTO rooms (owner_id, code_hash, allow_direct, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (owner_id) DO UPDATE SET code_hash = $2, allow_direct = $3, updated_at = now()`,
    [ownerId, codeHash, allowDirect],
  );
  return code;
}

export async function getRoom(ownerId: string): Promise<RoomRow | null> {
  const r = await query<RoomRow & { code_hash: string }>(
    'SELECT owner_id, allow_direct, code_hash FROM rooms WHERE owner_id = $1',
    [ownerId],
  );
  const row = r.rows[0];
  return row ? { owner_id: row.owner_id, allow_direct: row.allow_direct } : null;
}

/** Проверка кода входа в комнату хоста. */
export async function verifyRoomCode(ownerId: string, code: string): Promise<boolean> {
  const r = await query<{ code_hash: string }>(
    'SELECT code_hash FROM rooms WHERE owner_id = $1',
    [ownerId],
  );
  const hash = r.rows[0]?.code_hash;
  if (!hash) return false;
  return argon2.verify(hash, code).catch(() => false);
}
