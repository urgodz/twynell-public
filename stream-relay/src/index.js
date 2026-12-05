import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { startStream, stopStream, getStreams, handleProxy, controlStream } from './streamer.js';

const PORT = 3001;

// --- Конфиг из окружения (см. .env.example) ---
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const TURN_URL = process.env.TURN_URL || '';
const TURN_SECRET = process.env.TURN_STATIC_SECRET || '';
const TURN_TTL = Number(process.env.TURN_TTL || 3600);

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.json());

app.use((_req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  next();
});

// === Авторизация: проверяем Supabase access-token через /auth/v1/user ===
// (надёжно при любом алгоритме подписи токена — HS256/асимметричном).
async function verifyUser(token) {
  if (!token || !SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u?.id ? u : null;
  } catch {
    return null;
  }
}

function bearer(req) {
  const a = req.headers.authorization || '';
  return a.startsWith('Bearer ') ? a.slice(7) : '';
}

// Простой in-memory rate-limit (на IP, фиксированное окно) для публичных эндпоинтов.
const rlBuckets = new Map();
function rateLimit(req, res, max, windowMs) {
  if (rlBuckets.size > 5000) rlBuckets.clear(); // защита от роста карты
  const ip = req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const e = rlBuckets.get(ip);
  if (!e || now > e.reset) { rlBuckets.set(ip, { n: 1, reset: now + windowMs }); return true; }
  if (e.n >= max) { res.status(429).json({ error: 'too many requests' }); return false; }
  e.n++;
  return true;
}

// VIP+ гейт: серверную трансляцию могут ЗАПУСКАТЬ только vip/moderator/admin/creator.
// Роль читаем из public.profiles по токену самого юзера (RLS разрешает свою строку).
// Для роли 'vip' учитываем срок: vip_until IS NULL = навсегда.
const VIP_PLUS_ROLES = new Set(['creator', 'admin', 'moderator']);
async function isVipPlus(token, userId) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}&select=role,vip_until`, {
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
    });
    if (!r.ok) return false;
    const row = (await r.json())?.[0];
    if (!row) return false;
    if (VIP_PLUS_ROLES.has(row.role)) return true;
    return row.role === 'vip' && (!row.vip_until || new Date(row.vip_until) > new Date());
  } catch {
    return false;
  }
}

// === REST API ===

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, streams: getStreams().length });
});

// Список активных серверных трансляций (нужен гостю, чтобы понять — стрим есть).
app.get('/api/streams', (_req, res) => {
  res.json(getStreams());
});

// Эфемерные TURN-креды (CoTURN use-auth-secret). Публично: креды живут TURN_TTL сек.
app.get('/api/stream/turn-credentials', (req, res) => {
  if (!rateLimit(req, res, 60, 60000)) return;
  if (!TURN_SECRET) return res.status(503).json({ error: 'TURN not configured' });
  const expiry = Math.floor(Date.now() / 1000) + TURN_TTL;
  const username = `${expiry}:twynell`;
  const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
  res.json({ urls: TURN_URL, username, credential, ttl: TURN_TTL });
});

// Превью ссылки на товар: сервер тянет страницу и достаёт первое фото/заголовок/цену.
// Работает и в вебе (в отличие от Electron-only linkPreview). Требует авторизации.
function isPublicUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'http:' && x.protocol !== 'https:') return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local')) return false;
    if (/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return false;
    return true;
  } catch { return false; }
}
function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function metaContent(html, re) { const m = html.match(re); return m ? decodeEntities(m[1].trim()) : null; }
function parsePreview(html, base) {
  const og = (p) =>
    metaContent(html, new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']+)["']`, 'i')) ||
    metaContent(html, new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${p}["']`, 'i'));
  let image = og('og:image:secure_url') || og('og:image') || og('twitter:image') || og('twitter:image:src');
  if (!image) { const m = html.match(/<img[^>]+src=["']([^"']+)["']/i); if (m) image = m[1]; }
  if (image && !/^https?:\/\//i.test(image)) { try { image = new URL(image, base).href; } catch {} }
  const title = og('og:title') || metaContent(html, /<title[^>]*>([^<]+)<\/title>/i);
  let price = og('product:price:amount') || og('og:price:amount');
  if (!price) { const pm = html.match(/"price"\s*:\s*"?([\d][\d .,]{0,12})/i); if (pm) price = pm[1].trim(); }
  const currency = og('product:price:currency') || og('og:price:currency') || '';
  return { url: base, image: image || null, title: title || null, price: price ? (price + (currency ? ' ' + currency : '')) : null };
}
app.get('/api/stream/link-preview', async (req, res) => {
  if (!rateLimit(req, res, 30, 60000)) return;
  const target = String(req.query.url || '');
  if (!isPublicUrl(target)) return res.status(400).json({ error: 'bad url' });
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(target, {
      redirect: 'follow', signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'ru,en;q=0.9',
      },
    });
    clearTimeout(t);
    const ct = r.headers.get('content-type') || '';
    if (ct.startsWith('image/')) return res.json({ url: target, image: target, title: null, price: null });
    const html = (await r.text()).slice(0, 500000);
    res.json(parsePreview(html, target));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// Start a stream — только для авторизованного пользователя; roomId = его id.
app.post('/api/stream/start', async (req, res) => {
  const token = bearer(req);
  const u = await verifyUser(token);
  if (!u) return res.status(401).json({ error: 'unauthorized' });
  if (!(await isVipPlus(token, u.id))) {
    return res.status(403).json({ error: 'Серверная трансляция доступна только для VIP и выше' });
  }
  const { url, mode } = req.body || {};
  if (!url) return res.status(400).json({ error: 'url required' });
  try {
    const result = await startStream(u.id, url, mode);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Stop a stream — останавливаем ТОЛЬКО свою комнату.
app.post('/api/stream/stop', async (req, res) => {
  const u = await verifyUser(bearer(req));
  if (!u) return res.status(401).json({ error: 'unauthorized' });
  const stopped = stopStream(u.id);
  res.json({ stopped });
});

// Proxy video stream (server fetches, browser plays immediately)
app.get('/api/stream/proxy/:roomId', (req, res) => {
  handleProxy(req, res, req.params.roomId);
});

// === WebSocket: playback sync ===
// Host → Server: { type: 'sync', action: 'play'|'pause'|'seek', time }
// Server → Guests: broadcast same to all OTHER clients in the room.
const rooms = new Map(); // roomId → Set<WebSocket>

wss.on('connection', (ws) => {
  let currentRoom = null;

  ws.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());

      if (msg.type === 'join') {
        // Войти в комнату можно только с валидным токеном (любой авторизованный).
        const u = await verifyUser(msg.token);
        if (!u) { ws.close(); return; }
        currentRoom = msg.roomId;
        ws._userId = u.id; // для проверки «это хозяин комнаты» при управлении стримом
        ws._meta = { displayName: msg.displayName || 'друг', avatar: msg.avatar || null };
        if (!rooms.has(currentRoom)) rooms.set(currentRoom, new Set());
        rooms.get(currentRoom).add(ws);
        ws.send(JSON.stringify({ type: 'joined', roomId: currentRoom }));
        // Сообщаем остальным: участник подключился (с ником и аватаркой).
        for (const peer of rooms.get(currentRoom)) {
          if (peer !== ws && peer.readyState === 1) {
            peer.send(JSON.stringify({ type: 'peer', event: 'join', displayName: ws._meta.displayName, avatar: ws._meta.avatar }));
          }
        }
        console.log(`[WS] joined room ${currentRoom}`);
      }

      else if (msg.type === 'sync' && currentRoom) {
        const peers = rooms.get(currentRoom);
        if (peers) for (const peer of peers) {
          if (peer !== ws && peer.readyState === 1) {
            peer.send(JSON.stringify({ type: 'sync', roomId: currentRoom, action: msg.action, time: msg.time }));
          }
        }
      }

      else if (msg.type === 'chat' && currentRoom) {
        const peers = rooms.get(currentRoom);
        if (peers) for (const peer of peers) {
          if (peer !== ws && peer.readyState === 1) {
            peer.send(JSON.stringify({ type: 'chat', roomId: currentRoom, displayName: msg.displayName, text: msg.text }));
          }
        }
      }

      // Управление рендер-захватом: ТОЛЬКО хозяин комнаты (его id === roomId).
      else if (msg.type === 'control' && currentRoom && ws._userId === currentRoom) {
        controlStream(currentRoom, msg);
      }
    } catch (e) {
      console.error('[WS] Parse error:', e.message);
    }
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) rooms.delete(currentRoom);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Twynell Stream Relay listening on port ${PORT}`);
  console.log('HLS dir: /var/www/twynell/hls');
});
