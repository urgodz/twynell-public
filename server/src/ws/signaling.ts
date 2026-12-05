import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpsServer } from 'node:https';
import crypto from 'node:crypto';
import { z } from 'zod';
import { verifyAccess, type AccessClaims } from '../security/jwt.js';
import { checkWsOrigin } from '../security/origin.js';
import { generateTurnConfig } from '../security/turnCredentials.js';
import { roomManager } from './RoomManager.js';
import { MAX_PEERS_PER_ROOM, type Peer } from './Room.js';
import { cleanShortText } from '../utils/sanitize.js';
import { query } from '../db/index.js';
import { areFriends } from '../services/friends.js';
import { getRoom, verifyRoomCode } from '../services/rooms.js';
import { logger } from '../logger.js';

interface ConnState {
  claims: AccessClaims;
  peerId: string;
  ownerId: string | null; // id хоста комнаты, в которой находится этот сокет
  isAlive: boolean;
}

const sockState = new WeakMap<WebSocket, ConnState>();

const Incoming = z.object({
  id: z.string().optional(),
  action: z.string(),
  data: z.record(z.unknown()).optional(),
});

function reply(ws: WebSocket, id: string | undefined, ok: boolean, payload: unknown) {
  ws.send(JSON.stringify(ok ? { id, ok: true, data: payload } : { id, ok: false, error: payload }));
}

export function attachSignaling(server: HttpsServer): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  // upgrade: Origin allow-list (анти-CSWSH) + JWT ДО апгрейда.
  server.on('upgrade', (req, socket, head) => {
    if (!checkWsOrigin(req)) {
      logger.warn({ origin: req.headers.origin }, 'WS upgrade rejected: bad origin');
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    const url = new URL(req.url ?? '', `https://${req.headers.host}`);
    const token = url.searchParams.get('token') ?? '';
    let claims: AccessClaims;
    try { claims = verifyAccess(token); }
    catch { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockState.set(ws, { claims, peerId: crypto.randomUUID(), ownerId: null, isAlive: true });
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    const state = sockState.get(ws)!;
    ws.on('pong', () => { state.isAlive = true; });
    ws.on('message', (raw) => { void handleMessage(ws, state, raw.toString()); });
    ws.on('close', () => cleanupPeer(state));
    ws.on('error', () => cleanupPeer(state));
  });

  // heartbeat — отключаем «мёртвые» соединения.
  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      const st = sockState.get(ws);
      if (!st) continue;
      if (!st.isAlive) { ws.terminate(); continue; }
      st.isAlive = false; ws.ping();
    }
  }, 30_000);
  wss.on('close', () => clearInterval(interval));
  logger.info('WSS mesh signaling attached');
}

async function handleMessage(ws: WebSocket, state: ConnState, raw: string): Promise<void> {
  let msg: z.infer<typeof Incoming>;
  try { msg = Incoming.parse(JSON.parse(raw)); }
  catch { return reply(ws, undefined, false, 'malformed message'); }
  const { id, action } = msg;
  const data = (msg.data ?? {}) as Record<string, any>;

  try {
    switch (action) {
      case 'openRoom': return await onOpenRoom(ws, state, id, data);
      case 'requestJoin': return await onRequestJoin(ws, state, id, data);
      case 'approveJoin': return onApproveJoin(ws, state, id, data);
      case 'denyJoin': return onDenyJoin(ws, state, id, data);
      case 'signal': return onSignal(ws, state, id, data);
      case 'syncPlay':
      case 'syncPause':
      case 'syncSeek': return onSync(state, action, data);
      case 'chatMessage': return onChat(state, data);
      case 'moodUpdate': return await onMood(state, data);
      case 'leaveRoom': cleanupPeer(state); return reply(ws, id, true, { left: true });
      default: return reply(ws, id, false, `unknown action: ${action}`);
    }
  } catch (err) {
    logger.error({ err, action }, 'signaling handler error');
    reply(ws, id, false, 'internal error');
  }
}

// ── Хост открывает свою комнату ───────────────────────────────────────────────
async function onOpenRoom(ws: WebSocket, state: ConnState, id: string | undefined, data: any) {
  const ownerId = state.claims.sub;
  const dbRoom = await getRoom(ownerId);
  if (!dbRoom) return reply(ws, id, false, 'create room first (POST /api/rooms)');

  const room = roomManager.open(ownerId, dbRoom.allow_direct);
  // если хост уже был — заменяем его peer (переподключение)
  const existingHost = room.host();
  if (existingHost) room.members.delete(existingHost.peerId);

  const peer: Peer = {
    peerId: state.peerId, userId: ownerId,
    displayName: cleanShortText(data.displayName ?? 'host', 40), ws, isHost: true,
  };
  room.members.set(peer.peerId, peer);
  state.ownerId = ownerId;

  reply(ws, id, true, {
    roomId: ownerId,
    peerId: peer.peerId,
    isHost: true,
    allowDirect: room.allowDirect,
    iceConfig: generateTurnConfig(ownerId, room.allowDirect),
  });
}

// ── Гость просит войти: ДРУЖБА + КОД (затем подтверждение хоста) ───────────────
async function onRequestJoin(ws: WebSocket, state: ConnState, id: string | undefined, data: any) {
  const hostUserId = String(data.hostUserId ?? '');
  const code = String(data.code ?? '');
  const me = state.claims.sub;
  if (!hostUserId || hostUserId === me) return reply(ws, id, false, 'bad host');

  // Рубеж 0: хост должен быть онлайн и держать комнату открытой.
  const room = roomManager.get(hostUserId);
  if (!room || !room.host()) return reply(ws, id, false, 'host offline');
  if (room.isFull()) return reply(ws, id, false, `room full (max ${MAX_PEERS_PER_ROOM})`);

  // Рубеж 1: дружба.
  if (!(await areFriends(me, hostUserId))) return reply(ws, id, false, 'not a friend of host');
  // Рубеж 2: код.
  if (!(await verifyRoomCode(hostUserId, code))) return reply(ws, id, false, 'wrong code');

  const displayName = cleanShortText(data.displayName ?? 'friend', 40);
  const peer: Peer = { peerId: state.peerId, userId: me, displayName, ws, isHost: false };
  room.pending.set(peer.peerId, peer);
  state.ownerId = hostUserId;

  // Рубеж 3: ждём ручного подтверждения хоста.
  const host = room.host()!;
  host.ws.send(JSON.stringify({ event: 'joinRequest', data: { peerId: peer.peerId, userId: me, displayName } }));
  reply(ws, id, true, { status: 'pending' });
}

// ── Хост подтверждает вход ────────────────────────────────────────────────────
function onApproveJoin(ws: WebSocket, state: ConnState, id: string | undefined, data: any) {
  const room = hostRoom(state);
  if (!room) return reply(ws, id, false, 'not a host');
  const peerId = String(data.peerId ?? '');
  const peer = room.pending.get(peerId);
  if (!peer) return reply(ws, id, false, 'no such pending peer');
  if (room.isFull()) return reply(ws, id, false, 'room full');

  room.pending.delete(peerId);
  room.members.set(peerId, peer);
  reply(ws, id, true, { approved: peerId });

  // Гостю — параметры подключения. Хост является источником, поэтому offer'ы
  // инициирует он (см. событие peerJoined ниже).
  const host = room.host()!;
  room.sendTo(peerId, 'joinApproved', {
    roomId: room.ownerId,
    peerId,
    allowDirect: room.allowDirect,
    iceConfig: generateTurnConfig(peer.userId, room.allowDirect),
    host: { peerId: host.peerId, displayName: host.displayName },
    members: [...room.members.values()].map((p) => ({ peerId: p.peerId, displayName: p.displayName, isHost: p.isHost })),
  });
  // Хосту (и остальным) — новый участник; хост создаст offer к нему.
  room.broadcast('peerJoined', { peerId, displayName: peer.displayName }, peerId);
}

function onDenyJoin(ws: WebSocket, state: ConnState, id: string | undefined, data: any) {
  const room = hostRoom(state);
  if (!room) return reply(ws, id, false, 'not a host');
  const peerId = String(data.peerId ?? '');
  const peer = room.pending.get(peerId);
  if (peer) {
    room.pending.delete(peerId);
    peer.ws.send(JSON.stringify({ event: 'joinDenied', data: {} }));
  }
  reply(ws, id, true, { denied: peerId });
}

// ── Mesh-сигналинг: ретрансляция offer/answer/ICE между участниками ───────────
function onSignal(ws: WebSocket, state: ConnState, id: string | undefined, data: any) {
  const room = state.ownerId ? roomManager.get(state.ownerId) : undefined;
  if (!room || !room.isMember(state.peerId)) return reply(ws, id, false, 'not in room');
  const to = String(data.to ?? '');
  if (!room.isMember(to)) return reply(ws, id, false, 'target not in room');
  // Сервер НЕ разбирает payload (SDP/ICE) — только пересылает доверенному участнику.
  room.sendTo(to, 'signal', { from: state.peerId, payload: data.payload });
}

// ── Синхронизация плеера (только хост) ────────────────────────────────────────
function onSync(state: ConnState, action: string, data: any) {
  const room = state.ownerId ? roomManager.get(state.ownerId) : undefined;
  const peer = room?.members.get(state.peerId);
  if (!room || !peer || !peer.isHost) return;
  const event = action === 'syncPlay' ? 'sync:play' : action === 'syncPause' ? 'sync:pause' : 'sync:seek';
  room.broadcast(event, { positionSec: Number(data.positionSec) || 0, at: Date.now() }, peer.peerId);
}

function onChat(state: ConnState, data: any) {
  const room = state.ownerId ? roomManager.get(state.ownerId) : undefined;
  const peer = room?.members.get(state.peerId);
  if (!room || !peer) return;
  const text = cleanShortText(data.text ?? '', 500);
  if (text) room.broadcast('chat:message', { peerId: peer.peerId, displayName: peer.displayName, text, at: Date.now() });
}

async function onMood(state: ConnState, data: any) {
  const room = state.ownerId ? roomManager.get(state.ownerId) : undefined;
  const peer = room?.members.get(state.peerId);
  if (!room || !peer) return;
  const emoji = cleanShortText(data.emoji ?? '', 16);
  const label = cleanShortText(data.label ?? '', 60);
  if (!emoji) return;
  await query(
    `INSERT INTO moods (user_id, emoji, label, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (user_id) DO UPDATE SET emoji=$2, label=$3, updated_at=now()`,
    [peer.userId, emoji, label],
  );
  room.broadcast('mood:update', { userId: peer.userId, peerId: peer.peerId, emoji, label });
}

function hostRoom(state: ConnState) {
  const room = state.ownerId ? roomManager.get(state.ownerId) : undefined;
  const peer = room?.members.get(state.peerId);
  return room && peer?.isHost ? room : undefined;
}

function cleanupPeer(state: ConnState) {
  if (!state.ownerId) return;
  const room = roomManager.get(state.ownerId);
  if (!room) { state.ownerId = null; return; }
  const wasHost = room.members.get(state.peerId)?.isHost;
  room.members.delete(state.peerId);
  room.pending.delete(state.peerId);
  if (wasHost) {
    // Хост ушёл — закрываем комнату для всех.
    room.broadcast('roomClosed', {});
    roomManager.close(state.ownerId);
  } else {
    room.broadcast('peerLeft', { peerId: state.peerId });
    roomManager.maybeClose(state.ownerId);
  }
  state.ownerId = null;
}
