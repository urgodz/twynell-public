import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../security/jwt.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { upsertRoom, getRoom } from '../services/rooms.js';

export const roomsRouter = Router();

const CreateSchema = z.object({ allowDirect: z.boolean().optional() });

// Создать/пересоздать свою комнату → вернуть НОВЫЙ код (показывается один раз).
roomsRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = CreateSchema.safeParse(req.body ?? {});
    const allowDirect = parsed.success ? !!parsed.data.allowDirect : false;
    const code = await upsertRoom(req.auth!.sub, allowDirect);
    res.status(201).json({ roomId: req.auth!.sub, code, allowDirect });
  }),
);

// Состояние моей комнаты (без кода — код невосстановим, только пересоздание).
roomsRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const room = await getRoom(req.auth!.sub);
    res.json({ exists: !!room, allowDirect: room?.allow_direct ?? false });
  }),
);
