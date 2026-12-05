import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { encryptText, decryptText, deriveCoupleKey } from '../lib/crypto';
import {
  listMessages, sendMessage, avatarUrl, reencryptCoupleMessages,
  listConversations, createConversation, getConversationMessages, sendConversationMsg,
  inviteToConversation, leaveConversation, getFriendsData,
  markChatRead, unreadCounts, chatPeerRead, uploadChatMedia, sendFriendMsg, signedChatMedia,
  type ConversationInfo, type ConvMsg, type FriendInfo,
} from '../lib/data';
import GradientName from '../components/GradientName';
import { useSettings } from '../lib/settings';

// Заглушённые чаты (локально на устройстве).
const MUTED_KEY = 'twynell.mutedChats';
function readMuted(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(MUTED_KEY) || '[]')); } catch { return new Set(); } }

interface Decoded { id: string; senderId: string; text: string; createdAt: string; }
interface FriendChat { friend_id: string; display_name: string; username: string | null; last_msg: string | null; last_ts: string | null; }
interface FriendMsg { id: string; sender_id: string; text: string; created_at: string; kind?: string; media_url?: string | null; }

// Рендер тела сообщения: фото / голосовое / текст.
function MsgBody({ kind, media, text }: { kind?: string; media?: string | null; text: string }) {
  if (kind === 'image') return media
    ? <img src={media} alt="" loading="lazy" className="max-w-[240px] max-h-[260px] rounded-lg cursor-pointer block" onClick={() => window.open(media, '_blank')} />
    : <div className="text-blush/40 text-xs">📷 фото…</div>;
  if (kind === 'voice') return media
    ? <audio controls src={media} className="max-w-[240px] h-9" />
    : <div className="text-blush/40 text-xs">🎤 голосовое…</div>;
  return <div className="whitespace-pre-wrap break-words">{text}</div>;
}

type ChatTarget =
  | { type: 'couple' }
  | { type: 'friend'; friendId: string; name: string; login: string }
  | { type: 'conv'; convId: string; name: string };

export default function Messenger() {
  const { coupleKey, user, couple, unlock } = useSession();
  const [target, setTarget] = useState<ChatTarget>({ type: 'couple' });
  const [messages, setMessages] = useState<Decoded[]>([]);
  const [friendMsgs, setFriendMsgs] = useState<FriendMsg[]>([]);
  const [convMsgs, setConvMsgs] = useState<ConvMsg[]>([]);
  const [convos, setConvos] = useState<ConversationInfo[]>([]);
  const [text, setText] = useState('');
  const [friendChats, setFriendChats] = useState<FriendChat[]>([]);
  const [friendBusy, setFriendBusy] = useState(false);
  const [avatars, setAvatars] = useState<Record<string, string | null>>({});
  const bottom = useRef<HTMLDivElement>(null);
  const soundRef = useRef<HTMLAudioElement | null>(null);
  const playDingRef = useRef<() => void>(() => {});
  const lastDing = useRef(0);
  const { settings } = useSettings();
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [peerRead, setPeerRead] = useState<string | null>(null);
  const [muted, setMuted] = useState<Set<string>>(readMuted);
  const [recording, setRecording] = useState(false);
  const [sendingMedia, setSendingMedia] = useState(false);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({}); // путь → подписанная ссылка
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const canMedia = target.type !== 'couple'; // в парном E2EE-чате медиа нет (есть Альбом)

  const chatKey = target.type === 'couple' ? (couple ? 'couple:' + couple.id : '')
    : target.type === 'friend' ? 'friend:' + target.friendId
    : 'conv:' + target.convId;
  function toggleMute() {
    setMuted((s) => { const n = new Set(s); n.has(chatKey) ? n.delete(chatKey) : n.add(chatKey); localStorage.setItem(MUTED_KEY, JSON.stringify([...n])); return n; });
  }
  const loadUnread = useCallback(async () => { try { setUnread(await unreadCounts()); } catch { /* */ } }, []);
  useEffect(() => { void loadUnread(); const t = setInterval(() => void loadUnread(), 10000); return () => clearInterval(t); }, [loadUnread]);

  // Открытый чат помечаем прочитанным (при смене чата и приходе новых сообщений).
  useEffect(() => {
    if (!chatKey) return;
    void markChatRead(chatKey).then(() => { void loadUnread(); window.dispatchEvent(new CustomEvent('twynell:chat-read')); });
  }, [chatKey, messages.length, friendMsgs.length, convMsgs.length, loadUnread]);

  // Когда собеседник прочитал (вторая галочка) — для пары и друга.
  // Realtime по chat_reads → ✓✓ обновляется мгновенно; поллинг как подстраховка.
  useEffect(() => {
    if (target.type === 'conv' || !chatKey) { setPeerRead(null); return; }
    let active = true;
    const f = () => { void chatPeerRead(chatKey).then((v) => { if (active) setPeerRead(v); }); };
    f();
    const t = setInterval(f, 5000);
    const ch = supabase.channel('rt-reads-' + chatKey)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reads' }, () => f())
      .subscribe();
    return () => { active = false; clearInterval(t); supabase.removeChannel(ch); };
  }, [chatKey, target.type]);

  // Создание беседы
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [friends, setFriends] = useState<FriendInfo[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [inviteOpen, setInviteOpen] = useState(false);

  // Unlock / смена фразы пары
  const [phrase, setPhrase] = useState('');
  const [unlockErr, setUnlockErr] = useState('');
  const [showChange, setShowChange] = useState(false);
  const [newPhrase, setNewPhrase] = useState('');
  const [newPhrase2, setNewPhrase2] = useState('');
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeMsg, setChangeMsg] = useState('');

  async function doUnlock(e: React.FormEvent) {
    e.preventDefault(); setUnlockErr('');
    try { await unlock(phrase); } catch { setUnlockErr('Неверная фраза'); }
  }
  async function doChangePhrase(e: React.FormEvent) {
    e.preventDefault(); setChangeMsg('');
    if (newPhrase.length < 3) { setChangeMsg('Слишком короткая фраза'); return; }
    if (newPhrase !== newPhrase2) { setChangeMsg('Фразы не совпадают'); return; }
    if (!coupleKey || !couple?.kdfSalt) { setChangeMsg('Сначала разблокируйте чат'); return; }
    setChangeBusy(true);
    try {
      const newKey = await deriveCoupleKey(newPhrase, couple.kdfSalt);
      const n = await reencryptCoupleMessages(couple.id, coupleKey, newKey);
      await unlock(newPhrase);
      setShowChange(false); setNewPhrase(''); setNewPhrase2('');
      await loadCouple();
      window.alert(`Фраза изменена. Перешифровано сообщений: ${n}.\nВторой партнёр должен ввести новую фразу.`);
    } catch { setChangeMsg('Ошибка при смене фразы'); }
    setChangeBusy(false);
  }

  // ── Списки чатов ──
  const loadFriendChats = useCallback(async () => {
    const { data } = await supabase.rpc('list_friend_chats');
    setFriendChats((data as FriendChat[]) ?? []);
  }, []);
  const loadConvos = useCallback(async () => { setConvos(await listConversations()); }, []);
  useEffect(() => { void loadFriendChats(); void loadConvos(); }, [loadFriendChats, loadConvos]);
  // Колокольчик принял приглашение → обновить список бесед
  useEffect(() => {
    const h = () => void loadConvos();
    window.addEventListener('twynell:conversations-changed', h);
    const t = setInterval(() => void loadConvos(), 20000);
    return () => { window.removeEventListener('twynell:conversations-changed', h); clearInterval(t); };
  }, [loadConvos]);

  // Аватары: друзья + Я + партнёр по паре (иначе в чате пары/друга аватарок нет).
  useEffect(() => {
    const ids = new Set<string>(friendChats.map((f) => f.friend_id));
    if (user?.id) ids.add(user.id);
    if (couple?.partner?.id) ids.add(couple.partner.id);
    if (ids.size === 0) return;
    supabase.from('profiles').select('id,avatar_path').in('id', [...ids]).then(({ data }) => {
      const map: Record<string, string | null> = {};
      for (const p of data ?? []) map[p.id] = avatarUrl(p.avatar_path);
      setAvatars(map);
    });
  }, [friendChats, user?.id, couple?.partner?.id]);

  // ── Парный чат (E2EE) ──
  async function loadCouple() {
    if (!coupleKey || !couple) return;
    const rows = await listMessages(couple.id);
    setMessages(await Promise.all(rows.map(async (m) => ({
      id: m.id, senderId: m.sender_id, createdAt: m.created_at,
      text: await decryptText(coupleKey, m.iv, m.ciphertext).catch(() => '🔒'),
    }))));
  }
  useEffect(() => {
    if (target.type === 'couple' && coupleKey) { void loadCouple(); const t = setInterval(() => void loadCouple(), 4000); return () => clearInterval(t); }
  }, [coupleKey, couple?.id, target.type]);

  // ── Чат с другом ──
  const loadFriendMsgs = useCallback(async () => {
    if (target.type !== 'friend') return;
    setFriendBusy(true);
    const { data } = await supabase.rpc('get_friend_messages', { p_friend: target.friendId });
    setFriendMsgs(((data as FriendMsg[]) ?? []).reverse());
    setFriendBusy(false);
  }, [target.type === 'friend' ? (target as any).friendId : null]);
  useEffect(() => {
    if (target.type === 'friend') { void loadFriendMsgs(); const t = setInterval(() => void loadFriendMsgs(), 3000); return () => clearInterval(t); }
  }, [loadFriendMsgs, target.type]);

  // ── Беседа ──
  const loadConvMsgs = useCallback(async () => {
    if (target.type !== 'conv') return;
    setConvMsgs(await getConversationMessages(target.convId));
  }, [target.type === 'conv' ? (target as any).convId : null]);
  useEffect(() => {
    if (target.type === 'conv') { void loadConvMsgs(); const t = setInterval(() => void loadConvMsgs(), 3000); return () => clearInterval(t); }
  }, [loadConvMsgs, target.type]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, friendMsgs, convMsgs]);

  // Подписанные ссылки на медиа (приватный бакет): подписываем каждый путь один раз.
  useEffect(() => {
    const paths = new Set<string>();
    for (const m of friendMsgs) if (m.media_url) paths.add(m.media_url);
    for (const m of convMsgs) if (m.media_url) paths.add(m.media_url);
    const missing = [...paths].filter((p) => !(p in mediaUrls));
    if (!missing.length) return;
    void (async () => {
      const add: Record<string, string> = {};
      for (const p of missing) { const u = await signedChatMedia(p); if (u) add[p] = u; }
      if (Object.keys(add).length) setMediaUrls((c) => ({ ...c, ...add }));
    })();
  }, [friendMsgs, convMsgs, mediaUrls]);

  // Разблокируем автоплей звука после первого действия пользователя (политика браузера).
  useEffect(() => {
    const unlock = () => {
      try {
        if (!soundRef.current) soundRef.current = new Audio('/sounds/message.mp3');
        soundRef.current.volume = 0;
        soundRef.current.play().then(() => { soundRef.current?.pause(); if (soundRef.current) soundRef.current.currentTime = 0; }).catch(() => {});
      } catch { /* */ }
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);

  // Сигнал о входящем (с дебаунсом, учётом громкости и мута). Вызывается из realtime.
  playDingRef.current = () => {
    if (settings.soundVolume <= 0 || muted.has(chatKey)) return;
    const now = Date.now(); if (now - lastDing.current < 700) return; lastDing.current = now;
    try {
      if (!soundRef.current) soundRef.current = new Audio('/sounds/message.mp3');
      soundRef.current.volume = settings.soundVolume;
      soundRef.current.currentTime = 0;
      soundRef.current.play().catch(() => {});
    } catch { /* */ }
  };

  // Звонок по ФАКТУ нового входящего — работает и через realtime, и через поллинг
  // (на случай, если realtime-публикация ещё не включена). Дебаунс в playDing.
  const lastMsgIdRef = useRef<string | null>(null);
  useEffect(() => { lastMsgIdRef.current = null; }, [chatKey]); // сброс при смене чата
  useEffect(() => {
    const list = target.type === 'couple' ? messages.map((m) => ({ id: m.id, s: m.senderId }))
      : target.type === 'friend' ? friendMsgs.map((m) => ({ id: m.id, s: m.sender_id }))
      : convMsgs.map((m) => ({ id: m.id, s: m.sender_id }));
    const last = list[list.length - 1];
    if (!last) return;
    if (lastMsgIdRef.current === null) { lastMsgIdRef.current = last.id; return; } // первый показ — без звука
    if (last.id !== lastMsgIdRef.current) {
      lastMsgIdRef.current = last.id;
      if (last.s !== user?.id) playDingRef.current();
    }
  }, [messages, friendMsgs, convMsgs]);

  // REALTIME: мгновенная доставка сообщений активного чата (без ожидания поллинга).
  useEffect(() => {
    let ch: ReturnType<typeof supabase.channel> | null = null;
    if (target.type === 'couple' && couple) {
      ch = supabase.channel('rt-couple-' + couple.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `couple_id=eq.${couple.id}` }, () => void loadCouple())
        .subscribe();
    } else if (target.type === 'friend') {
      const fid = target.friendId;
      ch = supabase.channel('rt-friend-' + fid)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friend_messages' }, (p) => {
          const r = p.new as { sender_id?: string; friend_id?: string };
          if (r.sender_id === fid || r.friend_id === fid) void loadFriendMsgs();
        })
        .subscribe();
    } else if (target.type === 'conv') {
      ch = supabase.channel('rt-conv-' + target.convId)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversation_messages', filter: `conversation_id=eq.${target.convId}` }, () => void loadConvMsgs())
        .subscribe();
    }
    return () => { if (ch) supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, couple?.id, coupleKey]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const txt = text.trim();
    setText('');
    try {
      if (target.type === 'couple') {
        if (!coupleKey || !couple) return;
        const enc = await encryptText(coupleKey, txt);
        await sendMessage(couple.id, enc.ciphertext, enc.iv, 'text');
        await loadCouple();
      } else if (target.type === 'friend') {
        const { error } = await supabase.rpc('send_friend_msg', { p_friend: target.friendId, p_text: txt });
        if (!error) await loadFriendMsgs();
      } else {
        await sendConversationMsg(target.convId, txt);
        await loadConvMsgs();
      }
    } catch { /* */ }
  }

  // ── Медиа: фото + голосовые (только друзья/беседы) ──
  async function sendMedia(kind: 'image' | 'voice', blob: Blob, ext: string) {
    if (target.type === 'couple') return;
    setSendingMedia(true);
    try {
      const url = await uploadChatMedia(blob, ext);
      if (target.type === 'friend') { await sendFriendMsg(target.friendId, '', { kind, media: url }); await loadFriendMsgs(); }
      else { await sendConversationMsg(target.convId, '', { kind, media: url }); await loadConvMsgs(); }
    } catch (e) { window.alert('Не удалось отправить: ' + (e as Error).message); }
    setSendingMedia(false);
  }
  function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void sendMedia('image', f, (f.name.split('.').pop() || 'jpg').toLowerCase());
  }
  async function toggleRec() {
    if (recording) { recRef.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) void sendMedia('voice', blob, 'webm');
      };
      recRef.current = mr; mr.start(); setRecording(true);
    } catch { window.alert('Нет доступа к микрофону'); }
  }

  // ── Создание беседы ──
  async function openCreate() {
    setCreateOpen(true); setNewTitle(''); setPicked(new Set());
    setFriends((await getFriendsData()).friends);
  }
  async function doCreate() {
    if (!newTitle.trim() || picked.size === 0) return;
    try {
      const id = await createConversation(newTitle.trim(), [...picked]);
      setCreateOpen(false);
      await loadConvos();
      setTarget({ type: 'conv', convId: id, name: newTitle.trim() });
    } catch (e) { window.alert((e as Error).message); }
  }
  async function openInvite() {
    setFriends((await getFriendsData()).friends);
    setInviteOpen(true);
  }
  async function doInvite(friendId: string) {
    if (target.type !== 'conv') return;
    try { await inviteToConversation(target.convId, friendId); window.alert('Приглашение отправлено'); } catch (e) { window.alert((e as Error).message); }
    setInviteOpen(false);
  }
  async function doLeave() {
    if (target.type !== 'conv') return;
    if (!confirm('Выйти из беседы?')) return;
    await leaveConversation(target.convId);
    setTarget({ type: 'couple' });
    await loadConvos();
  }

  // Выделение цветом сообщения беседы (toggle). Права проверяет сервер.
  const canRed = user?.role === 'creator' || user?.role === 'admin' || user?.role === 'moderator' || !!user?.isCreator;
  const canGold = canRed || user?.role === 'vip';
  async function highlightConv(m: ConvMsg, color: string) {
    const next = m.highlight === color ? null : color;
    const { error } = await supabase.rpc('set_conv_msg_highlight', { p_msg: m.id, p_color: next });
    if (!error) await loadConvMsgs();
  }

  const selectedName = target.type === 'couple' ? 'Пара 💞' : target.name;

  const Avatar = ({ id, size = 7 }: { id: string; size?: number }) => {
    const cls = size === 5 ? 'w-5 h-5' : 'w-7 h-7';
    return avatars[id]
      ? <img src={avatars[id]!} alt="" className={`${cls} rounded-full object-cover ring-1 ring-rose/40 shrink-0`} />
      : <div className={`${cls} rounded-full bg-lilac/20 shrink-0 flex items-center justify-center text-[10px] text-lilac/50`}>?</div>;
  };
  const Badge = ({ n }: { n?: number }) => (n && n > 0
    ? <span className="ml-auto bg-rose text-night text-[10px] font-bold rounded-full min-w-[16px] h-4 px-1 grid place-items-center shrink-0">{n > 99 ? '99+' : n}</span>
    : null);

  return (
    <div className="flex gap-2 h-[calc(100vh-5rem)]">
      {/* Список чатов */}
      <div className="card w-56 shrink-0 flex flex-col gap-1 overflow-y-auto">
        <div className="text-blush/60 text-xs mb-1 font-semibold">Чаты</div>
        <button className={`text-left px-3 py-2 rounded-xl text-sm transition flex items-center gap-2 ${target.type === 'couple' ? 'bg-rose/20 text-rose font-semibold' : 'text-blush/70 hover:bg-lilac/10'}`}
          onClick={() => setTarget({ type: 'couple' })}>💞 Пара<Badge n={couple ? unread['couple:' + couple.id] : 0} /></button>

        <div className="flex items-center justify-between mt-1 px-1">
          <span className="text-blush/40 text-[10px]">Беседы</span>
          <button className="text-rose/70 hover:text-rose text-sm" title="Создать беседу" onClick={openCreate}>＋</button>
        </div>
        {convos.length === 0 && <div className="text-blush/30 text-xs px-1">Нет бесед</div>}
        {convos.map((c) => (
          <button key={c.id}
            className={`text-left px-3 py-2 rounded-xl text-sm transition truncate ${target.type === 'conv' && target.convId === c.id ? 'bg-rose/20 text-rose font-semibold' : 'text-blush/70 hover:bg-lilac/10'}`}
            onClick={() => setTarget({ type: 'conv', convId: c.id, name: c.title })}>
            <div className="flex items-center gap-2"><span className="truncate">💬 {c.title} <span className="text-blush/30 text-[10px]">· {c.member_count}</span></span><Badge n={unread['conv:' + c.id]} /></div>
            {c.last_text && <div className="text-[10px] text-blush/40 truncate mt-0.5">{c.last_text}</div>}
          </button>
        ))}

        <div className="text-blush/40 text-[10px] mt-1 px-1">Друзья</div>
        {friendChats.length === 0 && <div className="text-blush/30 text-xs px-1">Нет друзей</div>}
        {friendChats.map((f) => (
          <button key={f.friend_id}
            className={`text-left px-3 py-2 rounded-xl text-sm transition truncate ${target.type === 'friend' && target.friendId === f.friend_id ? 'bg-rose/20 text-rose font-semibold' : 'text-blush/70 hover:bg-lilac/10'}`}
            onClick={() => setTarget({ type: 'friend', friendId: f.friend_id, name: f.display_name, login: f.username || f.display_name })}>
            <div className="flex items-center gap-2"><Avatar id={f.friend_id} size={5} /><span className="truncate">{f.username || f.display_name}</span><Badge n={unread['friend:' + f.friend_id]} /></div>
            {f.last_msg && <div className="text-[10px] text-blush/40 truncate mt-0.5">{f.last_msg}</div>}
          </button>
        ))}
      </div>

      {/* Область чата */}
      <div className="card flex-1 flex flex-col min-w-0">
        <div className="flex items-center gap-2 mb-2">
          {target.type === 'friend' ? (
            <Link to={`/u/${encodeURIComponent(target.login)}`} className="text-blush/70 text-sm font-semibold truncate flex-1 hover:text-rose transition" title="Открыть профиль">{selectedName} ↗</Link>
          ) : (
            <div className="text-blush/70 text-sm font-semibold truncate flex-1">{selectedName}</div>
          )}
          {chatKey && (
            <button className="btn-ghost text-xs shrink-0" onClick={toggleMute} title={muted.has(chatKey) ? 'Включить уведомления' : 'Заглушить чат'}>{muted.has(chatKey) ? '🔕' : '🔔'}</button>
          )}
          {target.type === 'couple' && coupleKey && (
            <button className="btn-ghost text-xs shrink-0" onClick={() => setShowChange((v) => !v)} title="Сменить секретную фразу">🔑 Фраза</button>
          )}
          {target.type === 'conv' && (
            <div className="relative shrink-0 flex gap-1">
              <button className="btn-ghost text-xs" onClick={openInvite}>＋ Пригласить</button>
              <button className="btn-ghost text-xs text-rose" onClick={doLeave}>Выйти</button>
              {inviteOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setInviteOpen(false)} />
                  <div className="absolute top-full right-0 mt-1 z-40 card p-2 w-52 shadow-2xl animate-pop max-h-64 overflow-y-auto">
                    <div className="text-blush/60 text-xs mb-1">Пригласить друга</div>
                    {friends.length === 0 && <div className="text-blush/30 text-xs">Нет друзей</div>}
                    {friends.map((f) => (
                      <button key={f.id} className="block w-full text-left px-2 py-1 rounded-lg hover:bg-rose/15 text-sm" onClick={() => doInvite(f.id)}>{f.login}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {target.type === 'couple' && coupleKey && showChange && (
          <form onSubmit={doChangePhrase} className="card bg-night/40 flex flex-col gap-2 mb-2 text-sm">
            <div className="text-blush/80">Новая секретная фраза пары</div>
            <p className="text-blush/40 text-xs">Все сообщения будут перешифрованы. Второй партнёр должен ввести новую фразу.</p>
            <input className="input" type="password" placeholder="Новая фраза" value={newPhrase} onChange={(e) => setNewPhrase(e.target.value)} />
            <input className="input" type="password" placeholder="Повторите фразу" value={newPhrase2} onChange={(e) => setNewPhrase2(e.target.value)} />
            {changeMsg && <div className="text-rose text-xs">{changeMsg}</div>}
            <div className="flex gap-2">
              <button className="btn text-sm" disabled={changeBusy}>{changeBusy ? 'Меняем…' : 'Сменить'}</button>
              <button type="button" className="btn-ghost text-sm" onClick={() => setShowChange(false)}>Отмена</button>
            </div>
          </form>
        )}

        {target.type === 'couple' && !coupleKey ? (
          <form onSubmit={doUnlock} className="flex-1 flex flex-col items-center justify-center gap-3">
            <div className="text-blush/60 text-sm text-center">🔐 Введите секретную фразу пары</div>
            <p className="text-xs text-blush/40 text-center max-w-xs">У вас с партнёром одна фраза на двоих. Она нужна только для чата пары — друзья и беседы доступны без неё.</p>
            <input className="input max-w-xs" type="password" placeholder="Секретная фраза" value={phrase} onChange={(e) => setPhrase(e.target.value)} required />
            {unlockErr && <div className="text-rose text-xs">{unlockErr}</div>}
            <button className="btn">Разблокировать</button>
          </form>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto flex flex-col gap-2 pr-1">
              {/* Беседа: показываем имена и выделение цветом */}
              {target.type === 'conv' ? convMsgs.map((m, i) => {
                const mine = m.sender_id === user?.id;
                const hl = m.highlight === 'red' ? 'ring-1 ring-rose/60 bg-rose/15' : m.highlight === 'gold' ? 'ring-1 ring-amber-400/60 bg-amber-500/15' : '';
                const av = avatarUrl(m.avatar_path);
                // Ник — только над первым из подряд идущих сообщений одного автора.
                const showName = !mine && (i === 0 || convMsgs[i - 1]?.sender_id !== m.sender_id);
                return (
                  <div key={m.id} className={`group flex items-end gap-2 max-w-[80%] ${mine ? 'self-end flex-row-reverse' : 'self-start'}`}>
                    {showName
                      ? <Link to={`/u/${encodeURIComponent(m.display_name)}`} title="Открыть профиль" className="shrink-0">
                          {av ? <img src={av} alt="" className="w-7 h-7 rounded-full object-cover ring-1 ring-rose/40" />
                              : <div className="w-7 h-7 rounded-full bg-lilac/20 flex items-center justify-center text-[10px] text-lilac/50">?</div>}
                        </Link>
                      : <div className="w-7 shrink-0" />}
                    <div className={`rounded-2xl px-3 py-2 ${mine ? 'bg-rose text-night' : 'bg-night'} ${hl}`}>
                      {showName && <div className="text-[10px] mb-0.5"><Link to={`/u/${encodeURIComponent(m.display_name)}`} className="hover:underline"><GradientName name={m.display_name} color={m.name_color} /></Link></div>}
                      <MsgBody kind={m.kind} media={m.media_url ? mediaUrls[m.media_url] : null} text={m.text} />
                      <div className={`text-[10px] mt-1 ${mine ? 'text-night/60 text-right' : 'text-blush/50'}`}>
                        {new Date(m.created_at).toLocaleTimeString()}
                      </div>
                    </div>
                    {(canRed || canGold) && (
                      <span className="opacity-0 group-hover:opacity-100 transition flex gap-1 self-center">
                        {canRed && <button className="text-[10px]" title="Выделить красным" onClick={() => highlightConv(m, 'red')}>🔴</button>}
                        {canGold && <button className="text-[10px]" title="Выделить золотым" onClick={() => highlightConv(m, 'gold')}>🟡</button>}
                      </span>
                    )}
                  </div>
                );
              }) : (target.type === 'couple'
                ? messages.map((m) => ({ id: m.id, senderId: m.senderId, text: m.text, ts: m.createdAt, kind: 'text' as string, media: null as string | null }))
                : friendMsgs.map((m) => ({ id: m.id, senderId: m.sender_id, text: m.text, ts: m.created_at, kind: m.kind, media: m.media_url ?? null }))
              ).map((m) => {
                const mine = m.senderId === user?.id;
                const read = mine && !!peerRead && new Date(peerRead) >= new Date(m.ts);
                return (
                  <div key={m.id} className={`flex items-end gap-2 max-w-[80%] ${mine ? 'self-end flex-row-reverse' : 'self-start'}`}>
                    <Avatar id={m.senderId} />
                    <div className={`rounded-2xl px-3 py-2 ${mine ? 'bg-rose text-night' : 'bg-night'}`}>
                      <MsgBody kind={m.kind} media={m.media ? mediaUrls[m.media] : null} text={m.text} />
                      <div className={`text-[10px] mt-1 flex items-center gap-1 ${mine ? 'text-night/60 justify-end' : 'text-blush/50'}`}>
                        {new Date(m.ts).toLocaleTimeString()}
                        {mine && (
                          <span
                            className={`inline-flex text-[11px] leading-none ${read ? 'text-sky-400' : 'opacity-70'}`}
                            style={{ letterSpacing: '-0.34em', paddingRight: '0.34em' }}
                            title={read ? 'Прочитано' : 'Отправлено'}>{read ? '✓✓' : '✓'}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {target.type === 'friend' && friendBusy && <div className="text-blush/30 text-xs text-center">загрузка…</div>}
              <div ref={bottom} />
            </div>
            <form onSubmit={send} className="flex gap-2 mt-3 items-center">
              {canMedia && (
                <>
                  <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickPhoto} />
                  <button type="button" className="btn-ghost px-2 shrink-0" title="Отправить фото" disabled={sendingMedia} onClick={() => fileRef.current?.click()}>📷</button>
                  <button type="button" className={`btn-ghost px-2 shrink-0 ${recording ? 'text-rose animate-pulse' : ''}`} title={recording ? 'Остановить и отправить' : 'Записать голосовое'} disabled={sendingMedia} onClick={toggleRec}>{recording ? '⏹' : '🎤'}</button>
                </>
              )}
              <input className="input" placeholder={recording ? '● Идёт запись…' : sendingMedia ? 'Отправка…' : (target.type === 'couple' ? 'Сообщение (E2EE)…' : 'Сообщение…')} value={text} onChange={(e) => setText(e.target.value)} disabled={recording} />
              <button className="btn" disabled={sendingMedia}>➤</button>
            </form>
          </>
        )}
      </div>

      {/* Модалка создания беседы */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onMouseDown={() => setCreateOpen(false)}>
          <div className="card max-w-sm w-full mx-4 animate-pop flex flex-col gap-3" onMouseDown={(e) => e.stopPropagation()}>
            <div className="font-display text-rose text-lg">💬 Новая беседа</div>
            <input className="input" placeholder="Название беседы" value={newTitle} maxLength={60} onChange={(e) => setNewTitle(e.target.value)} autoFocus />
            <div className="text-blush/60 text-sm">Кого пригласить (друзья примут приглашение):</div>
            <div className="flex flex-col gap-1 max-h-52 overflow-y-auto">
              {friends.length === 0 && <div className="text-blush/40 text-sm">Сначала добавьте друзей.</div>}
              {friends.map((f) => {
                const on = picked.has(f.id);
                return (
                  <button key={f.id} type="button"
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left ${on ? 'bg-rose/20 text-rose' : 'hover:bg-lilac/10 text-blush/80'}`}
                    onClick={() => setPicked((s) => { const n = new Set(s); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n; })}>
                    <span className="w-4">{on ? '✓' : ''}</span>{f.login}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2 justify-end">
              <button className="btn-ghost text-sm" onClick={() => setCreateOpen(false)}>Отмена</button>
              <button className="btn text-sm" disabled={!newTitle.trim() || picked.size === 0} onClick={doCreate}>Создать</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
