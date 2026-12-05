import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { query } from '../db/index.js';
import { requireAuth } from '../security/jwt.js';
import { uploadLimiter } from '../security/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cleanShortText } from '../utils/sanitize.js';
import { putEncryptedObject, getObjectStream, removeObject } from '../storage/minio.js';

export const photosRouter = Router();

// Принимаем уже ЗАШИФРОВАННЫЙ блоб (AES-GCM, ключ — на клиенте). Лимит 15 МБ.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

interface PhotoRow {
  id: string;
  uploader_id: string;
  object_key: string;
  iv: string;
  caption_cipher: string | null;
  content_type: string;
  byte_size: string;
  created_at: string;
}

// ── Загрузка зашифрованного фото ──────────────────────────────────────────────
photosRouter.post(
  '/',
  requireAuth,
  uploadLimiter,
  upload.single('ciphertext'),
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    if (!coupleId) return res.status(400).json({ error: 'no couple' });
    if (!req.file) return res.status(400).json({ error: 'ciphertext file required' });

    const iv = cleanShortText(req.body?.iv ?? '', 64);
    if (!iv) return res.status(400).json({ error: 'iv required' });
    const captionCipher = req.body?.captionCipher ? cleanShortText(req.body.captionCipher, 4000) : null;
    // content_type клиент шлёт зашифрованным/нейтральным; храним как octet-stream.
    const objectKey = `${coupleId}/${crypto.randomUUID()}`;

    await putEncryptedObject(objectKey, req.file.buffer, 'application/octet-stream');

    const inserted = await query<{ id: string; created_at: string }>(
      `INSERT INTO photos (couple_id, uploader_id, object_key, iv, caption_cipher, content_type, byte_size)
       VALUES ($1, $2, $3, $4, $5, 'application/octet-stream', $6)
       RETURNING id, created_at`,
      [coupleId, req.auth!.sub, objectKey, iv, captionCipher, req.file.size],
    );
    res.status(201).json({ id: inserted.rows[0]!.id, createdAt: inserted.rows[0]!.created_at });
  }),
);

// ── Лента фото пары (только метаданные; блоб тянется отдельно) ─────────────────
photosRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    if (!coupleId) return res.json({ photos: [] });
    const rows = await query<PhotoRow>(
      `SELECT id, uploader_id, iv, caption_cipher, content_type, byte_size, created_at
       FROM photos WHERE couple_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [coupleId],
    );
    res.json({
      photos: rows.rows.map((p) => ({
        id: p.id,
        uploaderId: p.uploader_id,
        iv: p.iv,
        captionCipher: p.caption_cipher,
        byteSize: Number(p.byte_size),
        createdAt: p.created_at,
      })),
    });
  }),
);

// ── Последнее фото (для виджета: вернёт id, который приложение расшифрует) ──────
photosRouter.get(
  '/latest',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    if (!coupleId) return res.json({ photo: null });
    const rows = await query<PhotoRow>(
      `SELECT id, iv, created_at FROM photos WHERE couple_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [coupleId],
    );
    res.json({ photo: rows.rows[0] ?? null });
  }),
);

// ── Стрим шифротекста конкретного фото (проверяем принадлежность к паре) ───────
photosRouter.get(
  '/:id/blob',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    const rows = await query<PhotoRow>(
      'SELECT object_key FROM photos WHERE id = $1 AND couple_id = $2',
      [req.params.id, coupleId],
    );
    const photo = rows.rows[0];
    if (!photo) return res.status(404).json({ error: 'not found' });
    const stream = await getObjectStream(photo.object_key);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    stream.pipe(res);
  }),
);

// ── Удаление ──────────────────────────────────────────────────────────────────
photosRouter.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupleId = req.auth!.coupleId;
    const rows = await query<PhotoRow>(
      'SELECT object_key FROM photos WHERE id = $1 AND couple_id = $2',
      [req.params.id, coupleId],
    );
    const photo = rows.rows[0];
    if (!photo) return res.status(404).json({ error: 'not found' });
    await removeObject(photo.object_key).catch(() => undefined);
    await query('DELETE FROM photos WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }),
);
