import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { getFriendsData, type FriendInfo, avatarUrl } from '../lib/data';
import WebBrowser from './WebBrowser';
import Hls from 'hls.js';

interface JoinReq { requestId: string; requesterId: string; displayName: string }
interface ChatLine { displayName: string; text: string; senderId?: string; role?: string }

/**
 * Совместный просмотр: P2P-mesh (скриншеринг) + HLS server-stream (VIP+).
 * Доступ: друзья + код + подтверждение хоста.
 */
export default function WatchRoom() {
  const { user } = useSession();
  const origin = window.location.origin;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const initParams = useRef<any>(null);

  const [mode, setMode] = useState<'choose' | 'host' | 'hostServer' | 'guest'>('choose');
  const [code, setCode] = useState<string | null>(null);
  const [requests, setRequests] = useState<JoinReq[]>([]);
  const [friends, setFriends] = useState<FriendInfo[]>([]);
  const [guestHost, setGuestHost] = useState('');
  const [guestCode, setGuestCode] = useState('');
  const [status, setStatus] = useState('');
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [chatAvatars, setChatAvatars] = useState<Record<string, string | null>>({});
  const [chatText, setChatText] = useState('');
  const [drmOn, setDrmOn] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [volume, setVolume] = useState(1);
  const [toast, setToast] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [pinned, setPinned] = useState<any[]>([]);

  async function loadPinned(hostId: string) { const { data } = await supabase.rpc('get_pinned_messages', { p_room_id: hostId }); setPinned((data as any[]) ?? []); }
  async function pinMsg(c: ChatLine, h?: string) { if (!user) return; const hostId = mode === 'host' || mode === 'hostServer' ? user.id : guestHost; const { error } = await supabase.rpc('pin_message', { p_room_id: hostId, p_text: c.text, p_sender: c.displayName, p_highlight: h || null }); if (!error) await loadPinned(hostId); }
  async function unpinMsg(id: string) { const { error } = await supabase.rpc('unpin_message', { p_pin_id: id }); if (!error && user) { const hostId = mode === 'host' || mode === 'hostServer' ? user.id : guestHost; await loadPinned(hostId); } }

  // Server stream state
  const [serverUrl, setServerUrl] = useState('');
  const [serverBusy, setServerBusy] = useState(false);
  const [serverStreamReady, setServerStreamReady] = useState(false);
  const [serverPlaylist, setServerPlaylist] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [streamType, setStreamType] = useState('');   // 'capture' = рендер сайта (хост управляет страницей)
  const [cropMode, setCropMode] = useState(false);    // режим «обвести плеер мышью»
  const [cropped, setCropped] = useState(false);      // трансляция обрезана до выбранного плеера
  const [dragRect, setDragRect] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const [hlsReload, setHlsReload] = useState(0);      // форс-перезагрузка HLS (после обрезки плеера)
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsClosingRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsInstanceRef = useRef<Hls | null>(null);
  const isHostRef = useRef(false);

  // Текущий access-token Supabase (нужен серверу стрима для авторизации).
  async function authToken(): Promise<string> {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? '';
  }

  const isVipPlus = user?.role === 'vip' || user?.role === 'moderator' || user?.role === 'admin' || user?.isCreator;

  // Video loader: HLS (.m3u8) or direct MP4
  useEffect(() => {
    if (!serverPlaylist || !videoRef.current) return;
    const video = videoRef.current;
    setVideoLoading(true);

    // Cleanup previous
    if (hlsInstanceRef.current) {
      hlsInstanceRef.current.destroy();
      hlsInstanceRef.current = null;
    }

    const isHls = serverPlaylist.endsWith('.m3u8');
    // После обрезки плеера ffmpeg перезапускается → грузим плейлист заново (cache-bust).
    const loadUrl = hlsReload ? serverPlaylist + (serverPlaylist.includes('?') ? '&' : '?') + 'r=' + hlsReload : serverPlaylist;

    if (isHls && Hls.isSupported()) {
      // EVENT-плейлист: перемотка с начала, точная синхронизация. Хост слышит звук,
      // гость стартует приглушённым (политика автоплея) — размьютит в плеере.
      const hls = new Hls({ startPosition: 0, maxBufferLength: 60, backBufferLength: 0 });
      hls.loadSource(loadUrl);
      hls.attachMedia(video);
      hlsInstanceRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setVideoLoading(false);
        video.muted = !isHostRef.current;
        // Не автоплеим: воспроизведением управляет хост.
      });

      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          setVideoLoading(false);
          setStatus('Ошибка HLS: ' + data.details);
          hls.destroy();
        }
      });

      // Fallback: hide spinner when video starts playing
      video.addEventListener('playing', () => setVideoLoading(false), { once: true });
      // Absolute fallback: hide after 8 seconds
      setTimeout(() => setVideoLoading(false), 8000);
    } else {
      // Direct MP4 / proxy URL
      let retries = 0;
      const tryLoad = () => {
        video.src = loadUrl + (loadUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
        video.muted = !isHostRef.current; // хост со звуком, гость приглушён (автоплей)
        video.load();
      };

      const onCanPlay = () => { setVideoLoading(false); video.play().catch(() => {}); };
      const onError = () => {
        retries++;
        if (retries < 5) setTimeout(tryLoad, 1500);
        else { setVideoLoading(false); setStatus('Ошибка загрузки видео.'); }
      };

      video.addEventListener('canplay', onCanPlay);
      video.addEventListener('error', onError);
      video.addEventListener('playing', () => setVideoLoading(false), { once: true });
      setTimeout(() => setVideoLoading(false), 8000);
      tryLoad();

      return () => {
        video.removeEventListener('canplay', onCanPlay);
        video.removeEventListener('error', onError);
        video.pause();
        video.src = '';
      };
    }
  }, [serverPlaylist, hlsReload]);

  // ── WebSocket for server stream sync ──
  async function connectWs(roomId: string, asHost: boolean) {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    wsClosingRef.current = false;
    const token = await authToken();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/stream/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'join', roomId, token, displayName: user?.displayName }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'sync' && !asHost && videoRef.current) {
          const video = videoRef.current;
          switch (msg.action) {
            case 'play': video.play().catch(() => {}); break;
            case 'pause': video.pause(); break;
            case 'seek': video.currentTime = msg.time || 0; break;
            case 'time': // регулярный пульс хоста: догоняем позицию и состояние
              if (typeof msg.time === 'number' && Math.abs(video.currentTime - msg.time) > 1.5) video.currentTime = msg.time;
              if (msg.paused === true && !video.paused) video.pause();
              if (msg.paused === false && video.paused) video.play().catch(() => {});
              break;
          }
        } else if (msg.type === 'chat') {
          setChat((c) => [...c.slice(-100), { displayName: msg.displayName, text: msg.text }]);
        }
      } catch {}
    };

    // Авто-переподключение только если стрим НЕ остановлен намеренно.
    ws.onclose = () => { if (!wsClosingRef.current) setTimeout(() => void connectWs(roomId, asHost), 3000); };
  }

  function sendSync(action: string, time?: number) {
    wsRef.current?.send(JSON.stringify({ type: 'sync', action, time }));
  }

  // Хост управляет серверным рендером сайта: клики/скролл/кнопки летят в Chrome на сервере.
  function sendControl(msg: Record<string, unknown>) {
    try { wsRef.current?.send(JSON.stringify({ type: 'control', ...msg })); } catch { /* */ }
  }
  // После обрезки ffmpeg на сервере перезапускается (плейлист сбрасывается) → перезагрузим HLS.
  function reloadHls() { setTimeout(() => setHlsReload((n) => n + 1), 1600); }

  // ── Слой управления страницей (capture): клики/скролл + выбор плеера мышью ──
  function onOverlayClick(e: React.MouseEvent) {
    if (cropMode) return;
    const r = e.currentTarget.getBoundingClientRect();
    sendControl({ action: 'click', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  }
  function onOverlayDouble(e: React.MouseEvent) {
    if (cropMode) return;
    const r = e.currentTarget.getBoundingClientRect();
    sendControl({ action: 'dblclick', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  }
  function onOverlayWheel(e: React.WheelEvent) {
    if (!cropMode) sendControl({ action: 'scroll', dy: e.deltaY });
  }
  function onCropDown(e: React.PointerEvent) {
    if (!cropMode) return;
    const r = e.currentTarget.getBoundingClientRect();
    dragStart.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    setDragRect({ l: dragStart.current.x, t: dragStart.current.y, w: 0, h: 0 });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ }
  }
  function onCropMove(e: React.PointerEvent) {
    if (!cropMode || !dragStart.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top, s = dragStart.current;
    setDragRect({ l: Math.min(s.x, x), t: Math.min(s.y, y), w: Math.abs(x - s.x), h: Math.abs(y - s.y) });
  }
  function onCropUp(e: React.PointerEvent) {
    if (!cropMode || !dragStart.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top, s = dragStart.current;
    const l = Math.min(s.x, x), t = Math.min(s.y, y), w = Math.abs(x - s.x), h = Math.abs(y - s.y);
    dragStart.current = null; setDragRect(null); setCropMode(false);
    if (w > 24 && h > 24) {
      sendControl({ action: 'crop', x: l / r.width, y: t / r.height, w: w / r.width, h: h / r.height });
      setCropped(true); reloadHls();
    }
  }
  // Клавиатура → сервер (прокрутка PageUp/Down, стрелки, ввод текста в поиск/плеер).
  function onOverlayKey(e: React.KeyboardEvent) {
    const k = e.key;
    if (k === 'F5' || ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'r')) return; // не трогаем наш UI
    e.preventDefault();
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) sendControl({ action: 'key', text: k });
    else sendControl({ action: 'key', key: k });
  }

  // ── Server stream: start (url из браузера или из поля) ──
  async function startServerStream(urlArg?: string, mode?: string) {
    const target = (urlArg || serverUrl).trim();
    if (!target || !user) return;
    setServerBusy(true);
    setStatus(mode === 'page' ? 'Открываем страницу на сервере…' : 'Запускаем серверную трансляцию…');
    try {
      const roomId = user.id;
      const token = await authToken();
      const res = await fetch(`/api/stream/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ url: target, mode }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Stream error');
      const data = await res.json();
      setServerPlaylist(data.streamUrl || data.playlistUrl);
      setStreamType(data.type || '');
      setServerStreamReady(true);
      setStreaming(true);
      setStatus('');
      isHostRef.current = true;
      connectWs(roomId, true);
      setToast(data.type === 'capture' ? '🎬 Готово! Кликай по видео, чтобы включить нужный плеер' : '🎬 Трансляция запущена');
      setTimeout(() => setToast(''), 6000);
    } catch (e) {
      setStatus('Ошибка: ' + (e as Error).message);
      setToast('⚠️ Не удалось запустить'); setTimeout(() => setToast(''), 5000);
    }
    setServerBusy(false);
  }

  async function stopServerStream() {
    if (!user) return;
    if (!confirm('Завершить трансляцию для всех?')) return;
    const token = await authToken();
    await fetch('/api/stream/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    }).catch(() => {});
    wsClosingRef.current = true;
    wsRef.current?.close();
    hlsInstanceRef.current?.destroy(); hlsInstanceRef.current = null;
    setServerStreamReady(false); setServerPlaylist(null); setStreaming(false); setStatus('');
    setMode('choose');
  }

  // Гость покидает кинозал (стрим не останавливает — только отключается).
  function leaveStream() {
    wsClosingRef.current = true;
    wsRef.current?.close();
    hlsInstanceRef.current?.destroy(); hlsInstanceRef.current = null;
    setServerStreamReady(false); setServerPlaylist(null); setStreaming(false); setStatus('');
    setMode('choose');
  }

  // ── P2P (screen share) ──
  useEffect(() => { window.twynell?.getDrm?.().then(setDrmOn).catch(() => undefined); }, []);
  function toggleDrm() {
    const next = !drmOn;
    if (confirm(next
      ? 'Включить DRM-режим (для Netflix/Кинопоиск)? Приложение перезапустится, картинка станет тяжелее.'
      : 'Выключить DRM-режим? Приложение перезапустится (вернётся плавность для YouTube/Rutube/VK).')) {
      window.twynell?.setDrm?.(next);
    }
  }

  const toFrame = useCallback((type: string, payload: unknown = {}) => {
    frameRef.current?.contentWindow?.postMessage({ source: 'twynell-parent', type, payload }, origin);
  }, [origin]);

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      if (ev.origin !== origin) return;
      const m = ev.data;
      // Popup chat communication
      if (m && m.source === 'twynell-popout') {
        if (m.type === 'chat') {
          setChat((c) => [...c, { displayName: m.payload.displayName, text: m.payload.text }]);
          toFrame('chat', m.payload);
        }
        if (m.type === 'popout-ready') {
          // Send current chat history to popup
          const popup = (document.querySelector('[data-popout-ref]') as any)?.contentWindow;
          if (!popup) {
            // Find by name
            const w = window.open('', 'twynell-chat');
            if (w) {
              w.postMessage({ source: 'twynell-popout-event', type: 'history', payload: chat }, origin);
            }
          }
        }
        return;
      }
      if (!m || m.source !== 'twynell-rtc') return;
      switch (m.type) {
        case 'ready': if (initParams.current) toFrame(initParams.current.type, initParams.current.payload); break;
        case 'hostReady': setStatus('Комната открыта. Ждём друзей и запросы на вход.'); break;
        case 'joinRequest': setRequests((r) => [...r.filter((x) => x.requestId !== m.payload.requestId), m.payload]); break;
        case 'pending': setStatus('Ожидаем подтверждения хоста…'); break;
        case 'approved': setStatus('Вход подтверждён. Подключаемся…'); break;
        case 'denied': setStatus('Хост отклонил вход.'); break;
        case 'peerJoined': setStatus('Друг подключается 💞'); break;
        case 'peerLeft': setRequests((r) => r.filter((x) => x.requesterId !== m.payload.peerId)); break;
        case 'chat': {
          setChat((c) => [...c.slice(-100), m.payload]);
          // Forward to popup
          try {
            const w = window.open('', 'twynell-chat');
            if (w && !w.closed) w.postMessage({ source: 'twynell-popout-event', type: 'chat', payload: m.payload }, origin);
          } catch {}
          break;
        }
        case 'sync': setStatus(`Хост: ${m.payload.kind} @ ${Math.round(m.payload.positionSec)}с`); break;
        case 'streamStarted': setStreaming(true); setToast('🔴 Трансляция включена'); setTimeout(() => setToast(''), 5000); break;
        case 'streamEnded': setStreaming(false); break;
        case 'error': setStatus('Ошибка: ' + m.payload.message); break;
      }
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [origin, toFrame]);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const join = p.get('join'); const c = p.get('code');
    if (join && c) {
      setGuestHost(join); setGuestCode(c); setMode('guest');
      initParams.current = { type: 'initGuest', payload: { hostUserId: join, code: c, displayName: user?.displayName ?? 'friend' } };
      setTimeout(() => toFrame('initGuest', initParams.current.payload), 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function copyLink() {
    if (!code || !user) return;
    const base = import.meta.env.VITE_PUBLIC_WEB_URL || window.location.origin;
    navigator.clipboard?.writeText(`${base}/watch?join=${user.id}&code=${code}`);
    setStatus('Ссылка скопирована — отправь другу (он должен быть у тебя в друзьях).');
  }

  async function startHost() {
    initParams.current = { type: 'initHost', payload: { displayName: user?.displayName ?? 'host' } };
    setMode('host');
  }
  async function startHostServer() {
    setMode('hostServer');
    // Generate room code - try RPC, fallback to random
    const c = String(Math.floor(100000 + Math.random() * 900000));
    // Код храним в БД (необязательно для серверного стрима), но показываем всегда.
    try { await supabase.rpc('set_room_code', { p_code: c, p_allow_direct: false }); } catch { /* */ }
    setCode(c);
  }
  async function regenCode() {
    let c: string; let attempts = 0;
    do {
      c = String(Math.floor(100000 + Math.random() * 900000));
      attempts++;
      // Check if this code is already taken by another host
      try {
        const { data } = await supabase.rpc('is_room_code_taken', { p_code: c });
        if (!data && attempts < 10) continue; // free code — use it
      } catch { /* RPC may not exist, just use the code */ }
      break;
    } while (attempts < 10);
    setCode(c);
    try { await supabase.rpc('set_room_code', { p_code: c, p_allow_direct: false }); } catch { /* optional */ }
  }

  async function startGuestPicker() {
    setFriends((await getFriendsData()).friends);
    setMode('guest');
  }
  function joinFriend() {
    if (!guestHost || guestCode.length < 4) { setStatus('Выберите друга и код (4–6 цифр).'); return; }
    // P2P only: гость подключается по коду через WebRTC, без проверки серверных стримов
    initParams.current = { type: 'initGuest', payload: { hostUserId: guestHost, code: guestCode, displayName: user?.displayName ?? 'friend' } };
    toFrame('initGuest', initParams.current.payload);
    setStatus('Подключение…');
  }

  function approve(r: JoinReq) { toFrame('approve', { requestId: r.requestId }); setRequests((x) => x.filter((y) => y.requestId !== r.requestId)); }
  function deny(r: JoinReq) { toFrame('deny', { requestId: r.requestId }); setRequests((x) => x.filter((y) => y.requestId !== r.requestId)); }

  function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim()) return;
    setChat((c) => [...c, { displayName: 'Вы', text: chatText, senderId: user?.id, role: user?.role }]);
    if (mode === 'hostServer') {
      wsRef.current?.send(JSON.stringify({ type: 'chat', displayName: user?.displayName ?? 'Я', text: chatText }));
    } else {
      toFrame('chat', { displayName: user?.displayName ?? 'Я', text: chatText });
    }
    setChatText('');
  }

  // ── Пульс хоста: каждые 3с шлём позицию+состояние, чтобы гости держались синхронно
  //    и поздно зашедшие сразу догоняли. ──
  useEffect(() => {
    if (!serverStreamReady || !isHostRef.current) return;
    const t = setInterval(() => {
      const v = videoRef.current; const ws = wsRef.current;
      if (v && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'sync', action: 'time', time: v.currentTime, paused: v.paused }));
      }
    }, 3000);
    return () => clearInterval(t);
  }, [serverStreamReady]);

  // ── Cleanup ──
  useEffect(() => {
    return () => {
      wsRef.current?.close();
      hlsInstanceRef.current?.destroy();
    };
  }, []);

  // Пока мы ВНУТРИ комнаты (а не на экране выбора) — отключаем свайп между разделами
  // в App: в комнате горизонтальные жесты управляют стримом. На экране выбора свайп работает.
  useEffect(() => {
    const inRoom = mode !== 'choose';
    if (inRoom) document.body.dataset.inRoom = '1'; else delete document.body.dataset.inRoom;
    return () => { delete document.body.dataset.inRoom; };
  }, [mode]);

  // Чат просмотра — общий для кинозала и P2P-вида (одно определение).
  const chatPanel = (
    <div className="card flex flex-col min-h-0">
      <div className="text-blush/70 text-sm mb-2 flex items-center gap-2">
        <span>Чат просмотра</span>
        <button className="btn-ghost text-[10px] px-2 py-0.5 ml-auto" title="Чат в отдельном окне"
          onClick={() => {
            const popup = window.open(
              `/chat-popout.html?room=${user?.id}&name=${encodeURIComponent(user?.displayName || 'Я')}&uid=${user?.id}`,
              'twynell-chat', 'width=320,height=500,left=' + (screen.width - 340) + ',top=100'
            );
            if (popup) popup.focus();
            else alert('Разрешите всплывающие окна');
          }}>💬↗ Окно</button>
      </div>
      {pinned.length > 0 && (
        <div className="flex flex-col gap-1 mb-2 max-h-32 overflow-y-auto">
          {pinned.map((p: any) => (
            <div key={p.id} className={`text-xs rounded-lg px-2 py-1 flex items-start gap-1.5 ${p.highlight === 'red' ? 'bg-rose/20 ring-1 ring-rose/50' : p.highlight === 'gold' ? 'bg-amber-500/15 ring-1 ring-amber-400/50' : 'bg-rose/10'}`}>
              <span className="text-rose/60 shrink-0">📌</span>
              <div className="flex-1 min-w-0"><span className="text-rose/80 font-semibold">{p.sender_name}:</span> <span className="text-blush/70">{p.message_text}</span></div>
              {(user?.isCreator || user?.role === 'admin' || user?.role === 'moderator') && <button className="text-rose/50 hover:text-rose text-[10px] shrink-0" onClick={() => unpinMsg(p.id)}>✕</button>}
            </div>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto flex flex-col gap-1.5 text-sm">
        {chat.map((c, i) => {
          const roleBg = c.role === 'creator' ? 'bg-rose/20 ring-1 ring-rose/30' : c.role === 'admin' ? 'bg-purple-500/15' : c.role === 'moderator' ? 'bg-blue-500/10' : c.role === 'vip' ? 'bg-amber-500/10' : 'bg-white/3';
          const isAll = /@(all|everyone)\b/i.test(c.text);
          return (
            <div key={i} className={`group flex items-start gap-1.5 rounded-lg px-1.5 py-0.5 ${roleBg} ${isAll ? 'ring-1 ring-amber-400/60' : ''}`}>
              <div className="w-5 h-5 rounded-full bg-rose/20 shrink-0 flex items-center justify-center text-[9px] text-rose font-bold mt-0.5">{c.displayName.charAt(0).toUpperCase()}</div>
              <div className="flex-1 min-w-0"><span className="text-rose font-semibold text-xs">{c.displayName}:</span> <span className={`text-blush/80 text-xs ${isAll ? 'text-amber-300 font-semibold' : ''}`}>{c.text}</span></div>
              {(user?.role === 'vip' || user?.role === 'moderator' || user?.role === 'admin' || user?.isCreator) && (
                <div className="opacity-0 group-hover:opacity-100 transition flex gap-0.5 shrink-0">
                  <button className="text-[9px] text-rose/50 hover:text-rose" onClick={() => pinMsg(c, 'red')} title="Красный">🔴</button>
                  <button className="text-[9px] text-amber-400/50 hover:text-amber-400" onClick={() => pinMsg(c, 'gold')} title="Золотой">🟡</button>
                  <button className="text-[9px] text-blush/40 hover:text-blush" onClick={() => pinMsg(c)} title="Закрепить">📌</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <form onSubmit={sendChat} className="flex gap-2 mt-2">
        <input className="input" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Сообщение…" />
        <button className="btn">➤</button>
      </form>
    </div>
  );

  // ── Экран «готовим трансляцию» (пока сервер извлекает и кодирует видео) ──
  if (mode === 'hostServer' && serverBusy && !serverStreamReady) {
    return (
      <div className="grid place-items-center" style={{ height: 'calc(100vh - 5rem)' }}>
        <div className="card flex flex-col items-center gap-4 text-center max-w-sm">
          <div className="animate-spin w-12 h-12 border-4 border-amber-400/30 border-t-amber-400 rounded-full" />
          <div className="font-display text-amber-400 text-lg">🎬 Готовим трансляцию…</div>
          <p className="text-blush/60 text-sm">{status || 'Загружаем видео на сервер.'} Это может занять до минуты — потом откроется кинозал.</p>
        </div>
      </div>
    );
  }

  // ── Кинозал: серверный стрим запущен (как в Rave — видео + чат, ничего лишнего) ──
  if (serverStreamReady) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_clamp(260px,22vw,360px)] gap-2 h-[calc(100vh-4.8rem)]">
        <div className="flex flex-col gap-2 min-h-0">
          <div className="flex items-center gap-3 text-xs shrink-0">
            <span className="text-rose font-semibold">🔴 В эфире</span>
            {isHostRef.current ? (
              <>
                <span className="text-blush/60">Код: <span className="font-mono text-lilac select-all">{code}</span></span>
                <button className="btn-ghost text-xs" onClick={copyLink}>🔗 Ссылка</button>
                <button className="btn-ghost text-xs text-rose ml-auto" onClick={stopServerStream}>⏹ Завершить</button>
              </>
            ) : (
              <button className="btn-ghost text-xs text-rose ml-auto" onClick={leaveStream}>← Выйти из кинозала</button>
            )}
          </div>
          {isHostRef.current && streamType === 'capture' && (
            <div className="flex items-center gap-2 text-xs shrink-0 flex-wrap bg-night/40 rounded-lg px-2 py-1.5">
              <span className="text-amber-400 font-semibold">🖱 Это сайт на сервере</span>
              <button className="btn-ghost text-xs" onClick={() => sendControl({ action: 'scroll', x: 0.5, y: 0.5, dy: -1400 })} title="Прокрутить вверх">⬆ вверх</button>
              <button className="btn-ghost text-xs" onClick={() => sendControl({ action: 'scroll', x: 0.5, y: 0.5, dy: 1400 })} title="Прокрутить вниз (к плееру)">⬇ вниз</button>
              <button className={`btn-ghost text-xs ${cropMode ? 'text-rose font-semibold' : ''}`} onClick={() => setCropMode((v) => !v)}>
                ✂️ {cropMode ? 'Отмена' : 'Выбрать плеер'}
              </button>
              {cropped && <button className="btn-ghost text-xs" onClick={() => { sendControl({ action: 'uncrop' }); setCropped(false); reloadHls(); }}>🔳 Вся страница</button>}
              <button className="btn-ghost text-xs" onClick={() => sendControl({ action: 'fitVideo' })}>⛶ Развернуть (f)</button>
              <button className="btn-ghost text-xs" onClick={() => sendControl({ action: 'reload' })}>↻</button>
              <span className="text-blush/40 ml-auto">{cropMode ? 'обведи плеер мышью' : 'колесо/⬆⬇ — листать · клик — выбрать'}</span>
            </div>
          )}
          <div className="flex-1 min-h-0 bg-black rounded-xl overflow-hidden relative">
            {videoLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
                <div className="flex flex-col items-center gap-3">
                  <div className="animate-spin w-10 h-10 border-3 border-rose/30 border-t-rose rounded-full" />
                  <span className="text-blush/70 text-sm">Загрузка…</span>
                </div>
              </div>
            )}
            {/* Для рендера сайта НЕ показываем родные контролы видео — это живая страница, а не ролик. */}
            <video ref={videoRef} className="w-full h-full" controls={streamType !== 'capture'} playsInline muted
              onPlay={() => isHostRef.current && sendSync('play')}
              onPause={() => isHostRef.current && sendSync('pause')}
              onSeeked={(e) => isHostRef.current && sendSync('seek', e.currentTarget.currentTime)}
            />
            {/* Хост + рендер сайта: прозрачный слой — клики/скролл управляют страницей; в режиме «выбрать плеер» рисуем рамку обрезки. */}
            {isHostRef.current && streamType === 'capture' && (
              <div className="absolute inset-0 z-20 outline-none" tabIndex={0} style={{ cursor: cropMode ? 'crosshair' : 'pointer', touchAction: 'none' }}
                title={cropMode ? 'Обведи плеер мышью' : 'Кликай и листай — управляй страницей'}
                onClick={onOverlayClick} onDoubleClick={onOverlayDouble} onWheel={onOverlayWheel} onKeyDown={onOverlayKey}
                onPointerDown={(e) => { try { e.currentTarget.focus(); } catch { /* */ } onCropDown(e); }} onPointerMove={onCropMove} onPointerUp={onCropUp}>
                {dragRect && <div className="absolute border-2 border-rose bg-rose/20 pointer-events-none" style={{ left: dragRect.l, top: dragRect.t, width: dragRect.w, height: dragRect.h }} />}
                {cropMode && !dragRect && <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-rose text-night text-xs font-semibold px-3 py-1 rounded-full pointer-events-none">Обведи плеер мышью</div>}
              </div>
            )}
          </div>
        </div>
        {chatPanel}
        {toast && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-rose text-night font-semibold px-5 py-2 rounded-xl shadow-2xl animate-pop">{toast}</div>
        )}
      </div>
    );
  }

  // ── Choose screen ──
  if (mode === 'choose') {
    return (
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card text-center flex flex-col gap-3">
          <div className="text-4xl">🎬</div>
          <div className="font-display text-rose text-xl">Я хост</div>
          <p className="text-blush/70 text-sm">Открой комнату, задай код и пригласи друга. Видео идёт с твоего устройства.</p>
          <button className="btn" onClick={startHost}>Открыть комнату</button>
        </div>
        {isVipPlus && (
          <div className="card text-center flex flex-col gap-3 ring-1 ring-amber-500/40">
            <div className="text-4xl">🖥</div>
            <div className="font-display text-amber-400 text-xl">Серверный стрим</div>
            <p className="text-blush/70 text-sm">Выбери видео через встроенный браузер — сервер раздаст его всем участникам в качестве до 2K.</p>
            <button className="btn" onClick={startHostServer}>Серверная трансляция</button>
          </div>
        )}
        <div className="card text-center flex flex-col gap-3">
          <div className="text-4xl">🍿</div>
          <div className="font-display text-rose text-xl">Войти к другу</div>
          <p className="text-blush/70 text-sm">Нужно быть в друзьях у хоста, знать код и получить подтверждение входа.</p>
          <button className="btn-ghost" onClick={startGuestPicker}>Выбрать комнату</button>
        </div>
      </div>
    );
  }

  // ── Server stream host mode: ВЫБОР через встроенный браузер (десктоп) ──
  if (mode === 'hostServer' && !serverStreamReady) {
    if (window.twynell?.isDesktop) {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_clamp(260px,22vw,360px)] gap-2" style={{ height: 'calc(100vh - 4.5rem)' }}>
          <div className="flex flex-col gap-2 min-h-0 overflow-hidden">
            <div className="flex items-center gap-2 text-sm flex-wrap shrink-0">
              <span className="text-amber-400 font-semibold">🖥 Серверная трансляция</span>
              <span className="text-blush/50 text-xs hidden sm:inline">«🖥 Видео» — YouTube/VK; «🎬 Страница» — любой сайт с управлением (аниме, лордфильм)</span>
              {serverBusy && <span className="text-blush/70 text-xs animate-pulse ml-auto">{status || 'Запуск…'}</span>}
              <button className="btn-ghost text-xs text-rose ml-auto" onClick={() => setMode('choose')}>← Назад</button>
            </div>
            <div className="flex-1 min-h-0 relative">
              <WebBrowser onStream={(u, mode) => startServerStream(u, mode)} />
              {serverBusy && (
                <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 z-10 rounded-xl">
                  <div className="animate-spin w-10 h-10 border-3 border-amber-400/30 border-t-amber-400 rounded-full" />
                  <span className="text-amber-400 font-semibold">🎬 Готовим трансляцию…</span>
                  <span className="text-blush/50 text-xs">{status || 'Извлекаем видео…'}</span>
                </div>
              )}
            </div>
          </div>
          {chatPanel}
        </div>
      );
    }
    // ВЕБ: встроить видеосайты нельзя → принимаем ссылку.
    return (
      <div className="max-w-lg mx-auto flex flex-col gap-4">
        <div className="card flex flex-col gap-3">
          <div className="font-display text-amber-400 text-xl">🖥 Серверная трансляция</div>
          <p className="text-blush/60 text-sm">Вставь ссылку и выбери режим. Сервер сам загрузит и раздаст всем участникам.</p>
          <input className="input" placeholder="https://… (фильм, аниме, YouTube, .mp4/.m3u8)" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} />
          <div className="flex flex-col gap-2">
            <button className="btn" disabled={serverBusy || !serverUrl.trim()} onClick={() => startServerStream(undefined, 'auto')}>
              {serverBusy ? 'Запуск…' : '🖥 Видео (YouTube / VK / Rutube — без лагов)'}
            </button>
            <button className="btn" style={{ background: 'rgb(245 158 11)' }} disabled={serverBusy || !serverUrl.trim()} onClick={() => startServerStream(undefined, 'page')}>
              {serverBusy ? 'Запуск…' : '🎬 Страница целиком (аниме/лордфильм — управление плеером)'}
            </button>
          </div>
          <p className="text-blush/30 text-[11px]">«Страница» открывает сайт прямо на сервере — ты сам выберешь плеер, озвучку и фуллскрин, кликая по видео.</p>
          {status && <div className="text-blush/60 text-sm">{status}</div>}
          <button className="btn-ghost text-xs" onClick={() => setMode('choose')}>← Назад</button>
        </div>
      </div>
    );
  }

  // ── Main view (host / guest / server stream ready) ──
  return (
    <div className="relative grid grid-cols-1 lg:grid-cols-[1fr_clamp(260px,22vw,360px)] gap-2 h-[calc(100vh-4.8rem)]">
      <div className="flex flex-col gap-2 min-h-0">
        {/* Toolbar */}
        <div className="flex items-center gap-3 flex-wrap text-xs">
          <button className="btn-ghost text-xs" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '🗗 Свернуть' : '⛶ Растянуть видео'}
          </button>
          <button className="btn-ghost text-xs" onClick={() => {
            const popup = window.open(
              `/chat-popout.html?room=${user?.id}&name=${encodeURIComponent(user?.displayName || 'Я')}&uid=${user?.id}`,
              'twynell-chat', 'width=320,height=500,left=' + (screen.width - 340) + ',top=100'
            );
            if (popup) { popup.focus(); }
            else { alert('Разрешите всплывающие окна для этого сайта чтобы открыть чат.'); }
          }} title="Чат в отдельном окне">💬↗</button>
          {mode === 'guest' && (
            <label className="flex items-center gap-1 text-blush/70">
              🔊 <input type="range" min={0} max={1} step={0.05} value={volume}
                onChange={(e) => { const v = +e.target.value; setVolume(v); toFrame('setVolume', { v }); }} />
            </label>
          )}
          {serverStreamReady && isHostRef.current && (
            <div className="flex items-center gap-2">
              <button className="btn-ghost text-[10px] text-amber-400" onClick={() => sendSync('play')}>▶</button>
              <button className="btn-ghost text-[10px] text-amber-400" onClick={() => sendSync('pause')}>⏸</button>
            </div>
          )}
          {status && <span className="text-blush/60 truncate ml-auto">{status}</span>}
        </div>

        {/* Server stream video */}
        {serverStreamReady ? (
          <div className="flex-1 min-h-0 bg-black rounded-xl overflow-hidden relative">
            {videoLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
                <div className="flex flex-col items-center gap-3">
                  <div className="animate-spin w-10 h-10 border-3 border-rose/30 border-t-rose rounded-full" />
                  <span className="text-blush/70 text-sm">Загрузка видео...</span>
                </div>
              </div>
            )}
            <video ref={videoRef} className="w-full h-full" controls playsInline muted
              onPlay={() => isHostRef.current && sendSync('play')}
              onPause={() => isHostRef.current && sendSync('pause')}
              onSeeked={(e) => isHostRef.current && sendSync('seek', e.currentTarget.currentTime)}
            />
          </div>
        ) : mode === 'host' ? (
          <>
            <div className="flex-1 min-h-0"><WebBrowser /></div>
            <div className={expanded ? 'hidden' : 'card flex flex-wrap items-center gap-x-4 gap-y-2 py-2'}>
              <span className="text-blush/70 text-sm">Код:</span>
              <span className="text-xl font-mono text-lilac select-all">{code ?? '— нажми «Создать»'}</span>
              <button className="btn-ghost text-xs" onClick={regenCode}>{code ? 'Обновить' : 'Создать код'}</button>
              {code && <button className="btn-ghost text-xs" onClick={copyLink}>🔗 Ссылка</button>}
              {window.twynell?.isDesktop && (
                <button className="btn-ghost text-xs" onClick={toggleDrm}>DRM: {drmOn ? 'вкл' : 'выкл'}</button>
              )}
              <span className="text-blush/40 text-xs">|</span>
              {requests.length === 0 ? <span className="text-blush/40 text-xs">Запросов нет</span> : requests.map((r) => (
                <span key={r.requestId} className="flex items-center gap-1 text-sm">
                  👤 {r.displayName}
                  <button className="btn text-xs px-2" onClick={() => approve(r)}>Впустить</button>
                  <button className="btn-ghost text-xs px-2" onClick={() => deny(r)}>✕</button>
                </span>
              ))}
            </div>
            <div className={expanded ? 'hidden' : 'card p-1'}>
              <div className="h-24 bg-black rounded-lg overflow-hidden relative">
                <iframe ref={frameRef} src="/rtc.html" title="twynell-rtc"
                  sandbox="allow-same-origin allow-scripts allow-forms"
                  allow="autoplay; encrypted-media; display-capture" className="w-full h-full border-0" />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="card p-1 flex-1 min-h-0">
              <div className="h-full bg-black rounded-xl overflow-hidden">
                <iframe ref={frameRef} src="/rtc.html" title="twynell-rtc"
                  sandbox="allow-same-origin allow-scripts allow-forms"
                  allow="autoplay; encrypted-media" className="w-full h-full border-0" />
              </div>
            </div>
            <div className={expanded ? 'hidden' : 'card flex flex-wrap items-center gap-2 py-2'}>
              <select className="input max-w-[220px]" value={guestHost} onChange={(e) => setGuestHost(e.target.value)}>
                <option value="">— к кому подключиться —</option>
                {friends.map((f) => <option key={f.id} value={f.id}>{f.login}</option>)}
              </select>
              <input className="input max-w-[140px]" inputMode="numeric" maxLength={6} placeholder="Код"
                value={guestCode} onChange={(e) => setGuestCode(e.target.value.replace(/\D/g, ''))} />
              <button className="btn" onClick={joinFriend}>Войти</button>
            </div>
          </>
        )}

        {/* Server stream host controls */}
        {serverStreamReady && isHostRef.current && (
          <div className={expanded ? 'hidden' : 'card flex flex-wrap items-center gap-x-4 gap-y-2 py-2'}>
            <span className="text-amber-400 text-sm">🖥 Серверный стрим активен</span>
            <span className="text-blush/70 text-sm">Код: <span className="text-lilac font-mono">{code}</span></span>
            <button className="btn-ghost text-xs" onClick={copyLink}>🔗 Ссылка</button>
            <button className="btn-ghost text-xs text-rose" onClick={stopServerStream}>⏹ Остановить</button>
          </div>
        )}
      </div>

      {chatPanel}

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-rose text-night font-semibold px-5 py-2 rounded-xl shadow-2xl animate-pop">
          {toast}
        </div>
      )}
    </div>
  );
}
