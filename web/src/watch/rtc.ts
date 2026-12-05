/**
 * Изолированный P2P-mesh модуль (только внутри sandbox-iframe rtc.html).
 * Сигналинг — через Supabase Realtime (broadcast + presence), без своего сервера.
 *
 * Доступ к комнате (3 рубежа) обеспечивают функции БД:
 *   request_room_join (друг + код) → resolve_room_join (подтверждение хоста).
 * Канал Realtime — только транспорт; хост шлёт offer ТОЛЬКО одобренным гостям,
 * гость принимает offer ТОЛЬКО от владельца комнаты.
 *
 * IP-защита: iceConfig из lib/turn (сейчас прямой P2P+STUN; relay через TURN —
 * следующим шагом). Весь доступ к файлам/PeerConnection заперт в этом iframe.
 */
import { supabase } from '../lib/supabase';
import { getIceConfig, type IceConfig } from '../lib/turn';
import type { RealtimeChannel } from '@supabase/supabase-js';

const PARENT_ORIGIN = window.location.origin;
const stage = document.getElementById('stage') as HTMLVideoElement;
const hint = document.getElementById('hint') as HTMLDivElement;

let selfId = '';
let ownerId = '';
let isHost = false;
let iceConfig: IceConfig | null = null;
let channel: RealtimeChannel | null = null;
let reqChannel: RealtimeChannel | null = null;
let localStream: MediaStream | null = null;
const approved = new Set<string>();              // host: одобренные userId
const pcs = new Map<string, RTCPeerConnection>(); // peerId(userId) → соединение

function toParent(type: string, payload: unknown = {}) {
  window.parent.postMessage({ source: 'twynell-rtc', type, payload }, PARENT_ORIGIN);
}
const setHint = (t: string) => { hint.textContent = t; };

window.addEventListener('message', (ev: MessageEvent) => {
  if (ev.origin !== PARENT_ORIGIN) return;
  const d = ev.data;
  if (!d || d.source !== 'twynell-parent') return;
  switch (d.type) {
    case 'initHost': void initHost(d.payload); break;
    case 'initGuest': void initGuest(d.payload); break;
    case 'approve': void supabase.rpc('resolve_room_join', { p_request: d.payload.requestId, p_approve: true }); break;
    case 'deny': void supabase.rpc('resolve_room_join', { p_request: d.payload.requestId, p_approve: false }); break;
    case 'chat': channel?.send({ type: 'broadcast', event: 'chat', payload: { displayName: d.payload.displayName, text: String(d.payload.text ?? '') } }); break;
    case 'setVolume': stage.volume = Math.max(0, Math.min(1, Number(d.payload?.v ?? 1))); break; // ЛОКАЛЬНАЯ громкость
  }
});

async function whoAmI(): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) { toParent('error', { message: 'нет сессии' }); return false; }
  selfId = data.user.id;
  iceConfig = await getIceConfig();
  return true;
}

// ── ХОСТ ──────────────────────────────────────────────────────────────────────
async function initHost(p: { displayName: string }) {
  if (!(await whoAmI())) return;
  ownerId = selfId; isHost = true;

  // Подписка на заявки на вход в МОЮ комнату.
  reqChannel = supabase
    .channel(`reqs-${selfId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'room_requests', filter: `owner_id=eq.${selfId}` },
      (payload: any) => void onRequestChange(payload.new))
    .subscribe();

  // Уже ожидающие заявки (если гость постучался раньше).
  const { data: pending } = await supabase.from('room_requests')
    .select('id,requester_id,status').eq('owner_id', selfId).eq('status', 'pending');
  for (const r of pending ?? []) void onRequestChange(r);

  // Fallback-поллинг заявок: если Realtime не сработает (публикация/RLS/сеть),
  // хост всё равно увидит новые «стуки в дверь». Родитель дедуплицирует по requestId.
  setInterval(async () => {
    const { data } = await supabase.from('room_requests')
      .select('id,requester_id,status').eq('owner_id', selfId).eq('status', 'pending');
    for (const r of data ?? []) void onRequestChange(r);
  }, 4000);

  await joinChannel(p.displayName);
  toParent('hostReady', { roomId: selfId });
  setupHostSources();
}

async function onRequestChange(row: any) {
  if (!row) return;
  if (row.status === 'pending') {
    const { data: prof } = await supabase.from('profiles').select('display_name').eq('id', row.requester_id).maybeSingle();
    toParent('joinRequest', { requestId: row.id, requesterId: row.requester_id, displayName: prof?.display_name ?? 'друг' });
  } else if (row.status === 'approved') {
    approved.add(row.requester_id);                 // разрешаем медиа этому гостю
    if (pcs.has(row.requester_id)) return;
    // если гость уже на канале — подключаемся; иначе подключимся по presence join
    void connectToPeer(row.requester_id);
  }
}

function setupHostSources() {
  // Без россыпи кнопок: одна большая зона-кнопка. Один тап (нужен браузеру для
  // доступа к экрану) — и трансляция сразу уходит участникам.
  const overlay = document.createElement('button');
  overlay.textContent = '▶ Начать трансляцию';
  overlay.style.cssText = 'position:absolute;inset:0;border:0;background:rgba(19,16,28,.85);color:#ff6b9d;'
    + 'font:600 22px system-ui;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px';
  document.body.appendChild(overlay);
  setHint('');

  overlay.onclick = async () => {
    try {
      // Обычный запрос: пользователь сам выбирает в диалоге браузера «Вкладка».
      // Выбор «Вкладки» даёт НАТИВНЫЙ лок: стримится ТОЛЬКО она, переключение на
      // другие вкладки на стрим не влияет (показывается всё равно выбранная).
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 } } as MediaTrackConstraints,
        audio: true, // у вкладки Chrome появится галочка «Поделиться звуком вкладки»
      });
      useLocalStream(stream, true);
      overlay.remove();
      toParent('streamStarted');                   // родитель покажет тост на 5 сек
      // Когда хост остановит шеринг через системную плашку — снова показать кнопку.
      stream.getVideoTracks()[0]?.addEventListener('ended', () => { localStream = null; toParent('streamEnded'); setupHostSources(); });
    } catch (e) { setHint('Не удалось начать: ' + (e as Error).message); }
  };
}

function useLocalStream(stream: MediaStream, isScreen: boolean) {
  localStream = stream;
  for (const t of stream.getVideoTracks()) (t as MediaStreamTrack & { contentHint: string }).contentHint = 'motion';
  // Показываем превью всегда (muted чтобы избежать эха)
  stage.srcObject = stream;
  stage.muted = false; // хост слышит звук через Twynell, вкладку-источник нужно замьютить вручную
  stage.volume = 1;
  stage.play().catch(() => {});
  setHint(isScreen ? '🎬 Трансляция идёт! Замьютите вкладку-источник чтобы не было эха.' : 'Трансляция файла идёт.');
  const v = stream.getVideoTracks()[0];
  if (v) v.onended = () => { setHint('Демонстрация остановлена.'); localStream = null; };
  for (const id of approved) void connectToPeer(id);   // догоняем уже одобренных
}

async function connectToPeer(peerId: string) {
  if (!localStream || !iceConfig || pcs.has(peerId) || !approved.has(peerId)) return;
  const pc = new RTCPeerConnection(iceConfig);
  pcs.set(peerId, pc);
  for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  // Ограничиваем битрейт видео — против перегрузки канала и подлагиваний.
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind === 'video') {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
      params.encodings[0]!.maxBitrate = 3_000_000; // ~3 Мбит/с
      await sender.setParameters(params).catch(() => undefined);
    }
  }
  pc.onicecandidate = (e) => { if (e.candidate) sendSignal(peerId, { kind: 'candidate', candidate: e.candidate }); };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') closePeer(peerId); };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  sendSignal(peerId, { kind: 'offer', sdp: pc.localDescription });
}

// ── ГОСТЬ ─────────────────────────────────────────────────────────────────────
async function initGuest(p: { hostUserId: string; code: string; displayName: string }) {
  if (!(await whoAmI())) return;
  ownerId = p.hostUserId; isHost = false;

  // Слушаем статус СВОЕЙ заявки.
  reqChannel = supabase
    .channel(`myreq-${selfId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'room_requests', filter: `requester_id=eq.${selfId}` },
      async (payload: any) => {
        const row = payload.new;
        if (!row || row.owner_id !== ownerId) return;
        if (row.status === 'approved') { await joinChannel(p.displayName); toParent('approved'); setHint('Подключение к хосту…'); }
        else if (row.status === 'denied') { toParent('denied'); setHint('Хост отклонил вход.'); }
      })
    .subscribe();

  // Рубежи 1+2 (друг + код) проверит функция БД.
  const { error } = await supabase.rpc('request_room_join', { p_owner: p.hostUserId, p_code: p.code });
  if (error) {
    const msg = /friend/.test(error.message) ? 'Вы не в друзьях у хоста' : /code/.test(error.message) ? 'Неверный код' : error.message;
    toParent('error', { message: msg }); return;
  }
  toParent('pending'); setHint('Ожидаем подтверждения хоста…');

  // Fallback: polling every 3s in case Realtime doesn't fire
  const poll = setInterval(async () => {
    const { data: row } = await supabase.from('room_requests')
      .select('status').eq('owner_id', p.hostUserId).eq('requester_id', selfId).maybeSingle();
    if (row?.status === 'approved') { clearInterval(poll); await joinChannel(p.displayName); toParent('approved'); setHint('Подключение к хосту…'); }
    else if (row?.status === 'denied') { clearInterval(poll); toParent('denied'); setHint('Хост отклонил вход.'); }
  }, 3000);
}

// ── Общий канал комнаты (broadcast + presence) ────────────────────────────────
function joinChannel(displayName: string): Promise<void> {
  return new Promise((resolve) => {
    channel = supabase.channel(`room-${ownerId}`, { config: { presence: { key: selfId }, broadcast: { self: false } } });
    channel
      .on('broadcast', { event: 'signal' }, ({ payload }: any) => { if (payload.to === selfId) void onSignal(payload.from, payload.data); })
      .on('broadcast', { event: 'chat' }, ({ payload }: any) => toParent('chat', payload))
      .on('broadcast', { event: 'sync' }, ({ payload }: any) => toParent('sync', payload))
      .on('presence', { event: 'join' }, ({ key, newPresences }: any) => {
        if (isHost && key !== selfId) { 
          const peer = newPresences?.find((p: any) => p.userId === key);
          const peerName = peer?.displayName || 'Гость';
          channel?.send({ type: 'broadcast', event: 'chat', payload: { displayName: '🔔', text: `${peerName} подключился` } });
          toParent('peerJoined', { peerId: key }); void connectToPeer(key); 
        }
      })
      .on('presence', { event: 'leave' }, ({ key }: any) => { closePeer(key); toParent('peerLeft', { peerId: key }); })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') { void channel!.track({ userId: selfId, displayName, isHost }); resolve(); }
      });
  });
}

function sendSignal(to: string, data: unknown) {
  channel?.send({ type: 'broadcast', event: 'signal', payload: { to, from: selfId, data } });
}

async function onSignal(from: string, data: any) {
  if (!iceConfig) return;
  if (isHost) {
    const pc = pcs.get(from);
    if (!pc) return;
    if (data.kind === 'answer') await pc.setRemoteDescription(data.sdp).catch(() => undefined);
    else if (data.kind === 'candidate') await pc.addIceCandidate(data.candidate).catch(() => undefined);
  } else {
    if (from !== ownerId) return;                 // гость принимает только от владельца
    let pc = pcs.get(from);
    if (data.kind === 'offer') {
      pc = new RTCPeerConnection(iceConfig);
      pcs.set(from, pc);
      pc.ontrack = (e) => { stage.srcObject = e.streams[0] ?? null; stage.muted = false; setHint(''); };
      pc.onicecandidate = (e) => { if (e.candidate) sendSignal(from, { kind: 'candidate', candidate: e.candidate }); };
      await pc.setRemoteDescription(data.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal(from, { kind: 'answer', sdp: pc.localDescription });
    } else if (data.kind === 'candidate' && pc) {
      await pc.addIceCandidate(data.candidate).catch(() => undefined);
    }
  }
}

function closePeer(peerId: string) {
  const pc = pcs.get(peerId);
  if (pc) { pc.close(); pcs.delete(peerId); }
}

window.addEventListener('beforeunload', () => {
  if (channel) supabase.removeChannel(channel);
  if (reqChannel) supabase.removeChannel(reqChannel);
});

toParent('ready');
