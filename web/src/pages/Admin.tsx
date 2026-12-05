import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { avatarUrl } from '../lib/data';
import GradientName from '../components/GradientName';
import TwoFactorGate from '../components/TwoFactorGate';

interface AdminUser {
  id: string; username: string | null; display_name: string; email: string | null;
  name_emoji: string | null; banned: boolean; is_creator: boolean;
  role: string; banned_until: string | null; vip_until: string | null; muted_until: string | null;
  consent_ip?: string | null; consent_at?: string | null;
}

interface AdminChatMsg {
  id: string; sender_id: string; display_name: string; text: string; created_at: string;
  reply_to: string | null; reply_text: string | null; reply_name: string | null;
  highlight: string | null;
}

const ALL_EMOJI = ['', '👑', '⭐', '💎', '🔥', '😈', '🐺', '🌹', '🦄', '🎀', '⚡', '🔰', '🌸', '💫', '✨', '🍀', '🌙', '🐉', '🦊', '🐱', '💀', '👻', '🤖', '🐲', '🦋', '🌈', '💜', '🪐', '🍒'];

const ROLE_COLORS: Record<string, string> = {
  creator: 'bg-rose text-white font-bold',
  admin: 'bg-purple-600 text-white font-bold',
  moderator: 'bg-blue-600 text-white font-bold',
  vip: 'bg-amber-500 text-black font-bold',
  user: 'bg-slate-700/50 text-slate-300',
};

const ROLE_LABEL: Record<string, string> = {
  creator: 'Создатель',
  admin: 'Админ',
  moderator: 'Модер',
  vip: 'VIP',
  user: 'Юзер',
};

const ROLE_ICON: Record<string, string> = {
  creator: '👑',
  admin: '⚡',
  moderator: '🔰',
  vip: '⭐',
  user: '',
};

type DropdownType = null | { userId: string; kind: 'role'; btnRect: DOMRect } | { userId: string; kind: 'emoji'; btnRect: DOMRect };

function AdminPanel() {
  const { user } = useSession();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [chat, setChat] = useState<AdminChatMsg[]>([]);
  const [chatAvatars, setChatAvatars] = useState<Record<string, string | null>>({});
  const [chatColors, setChatColors] = useState<Record<string, string | null>>({});
  const [chatText, setChatText] = useState('');
  const [replyTo, setReplyTo] = useState<AdminChatMsg | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [pinned, setPinned] = useState<any[]>([]);
  const chatBottom = useRef<HTMLDivElement>(null);

  const [modal, setModal] = useState<{ type: string; userId: string; label: string } | null>(null);
  const [modalDays, setModalDays] = useState('30');
  const [modalBusy, setModalBusy] = useState(false);
  const [dropdown, setDropdown] = useState<DropdownType>(null);

  const myRole = user?.role || 'user';
  const isCreator = myRole === 'creator' || user?.isCreator;
  const isAdmin = myRole === 'admin' || isCreator;
  const isMod = myRole === 'moderator' || isAdmin;

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('admin_list_users');
      if (error) setErr(error.message); else setUsers((data as AdminUser[]) ?? []);
    } catch { /* RPC not available yet */ }
  }, []);
  useEffect(() => { if (isMod) void load(); }, [load, isMod]);

  const loadChat = useCallback(async () => {
    if (!isMod) return;
    try {
      const { data } = await supabase.rpc('admin_chat_list');
      setChat(((data as AdminChatMsg[]) ?? []).reverse());
    } catch { /* RPC not available */ }
  }, [isMod]);
  useEffect(() => { void loadChat(); const t = setInterval(() => void loadChat(), 5000); return () => clearInterval(t); }, [loadChat]);
  useEffect(() => { chatBottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat, pinned]);

  const ADMIN_ROOM = '00000000-0000-0000-0000-000000000000';

  async function loadPinned() {
    const { data } = await supabase.rpc('get_pinned_messages', { p_room_id: ADMIN_ROOM });
    setPinned((data as any[]) ?? []);
  }
  useEffect(() => { if (isMod) void loadPinned(); }, [isMod]);
  // Закрепление — БЕЗ цвета (отдельно от выделения).
  async function pinAdminMsg(m: AdminChatMsg) {
    try {
      const { error } = await supabase.rpc('pin_message', { p_room_id: ADMIN_ROOM, p_text: m.text, p_sender: m.display_name, p_highlight: null });
      if (error) showErr(error.message);
      else await loadPinned();
    } catch (e) { showErr('Pin: ' + (e as Error).message); }
  }
  async function unpinAdminMsg(id: string) {
    const { error } = await supabase.rpc('unpin_message', { p_pin_id: id });
    if (!error) await loadPinned();
  }
  // Выделение цветом САМОГО сообщения (toggle): повторный тем же цветом — снять.
  async function highlightAdminMsg(m: AdminChatMsg, color: string) {
    const next = m.highlight === color ? null : color;
    const { error } = await supabase.rpc('set_admin_msg_highlight', { p_msg: m.id, p_color: next });
    if (error) { showErr(error.message); return; }
    await loadChat();
  }

  // Load avatars for chat messages
  useEffect(() => {
    const ids = [...new Set(chat.map(m => m.sender_id))];
    if (!ids.length) return;
    supabase.from('profiles').select('id,avatar_path,name_color').in('id', ids).then(({ data }) => {
      const map: Record<string, string | null> = {};
      const cmap: Record<string, string | null> = {};
      for (const p of (data ?? [])) { map[p.id] = avatarUrl(p.avatar_path); cmap[p.id] = p.name_color; }
      setChatAvatars(map);
      setChatColors(cmap);
    });
  }, [chat]);

  function showOk(msg: string) { setOk(msg); setTimeout(() => setOk(''), 3000); }
  function showErr(msg: string) { setErr(msg); setTimeout(() => setErr(''), 5000); }

  async function doSetRole(u: AdminUser, role: string) {
    setDropdown(null);
    if (role === 'vip') { setModal({ type: 'vip', userId: u.id, label: u.username || u.display_name }); return; }
    const { error } = await supabase.rpc('admin_set_role', { p_user: u.id, p_role: role });
    if (error) { showErr(error.message); return; }
    showOk(`Роль «${ROLE_LABEL[role] || role}» выдана`);
    await load();
  }

  async function doBan() {
    if (!modal) return;
    const days = parseInt(modalDays) || 30;
    setModalBusy(true);
    const { error } = await supabase.rpc('admin_ban_user', { p_user: modal.userId, p_days: days });
    setModalBusy(false);
    if (error) { showErr(error.message); return; }
    showOk(`Забанен на ${days} дн.`);
    setModal(null);
    await load();
  }

  async function doGrantVip() {
    if (!modal) return;
    const days = parseInt(modalDays) || 30;
    setModalBusy(true);
    const { error } = await supabase.rpc('admin_set_vip', { p_user: modal.userId, p_days: days });
    setModalBusy(false);
    if (error) { showErr(error.message); return; }
    showOk(`VIP выдан на ${days} дн.`);
    setModal(null);
    await load();
  }

  async function doConfirmMute() {
    if (!modal) return;
    const minutes = parseInt(modalDays) || 60;
    setModalBusy(true);
    const { error } = await supabase.rpc('mod_mute_user', { p_user: modal.userId, p_minutes: minutes });
    setModalBusy(false);
    if (error) { showErr(error.message); return; }
    showOk(`Замучен на ${minutes} мин.`);
    setModal(null);
    await load();
  }

  async function doUnban(u: AdminUser) {
    const { error } = await supabase.rpc('admin_unban', { p_user: u.id });
    if (error) { showErr(error.message); return; }
    showOk('Разбанен');
    await load();
  }

  async function doMute(u: AdminUser) {
    setModal({ type: 'mute', userId: u.id, label: u.username || u.display_name });
  }

  async function doUnmute(u: AdminUser) {
    const { error } = await supabase.rpc('mod_unmute', { p_user: u.id });
    if (error) { showErr(error.message); return; }
    showOk('Размучен');
    await load();
  }

  async function doSetEmoji(u: AdminUser, emoji: string) {
    setDropdown(null);
    const { error } = await supabase.rpc('admin_set_emoji', { p_user: u.id, p_emoji: emoji });
    if (error) { showErr(error.message); return; }
    setUsers((list) => list.map((x) => x.id === u.id ? { ...x, name_emoji: emoji || null } : x));
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim() || chatBusy) return;
    const txt = chatText.trim();
    const reply = replyTo?.id ?? null;
    setChatBusy(true);
    setChatText('');
    setReplyTo(null);
    try {
      const { error } = await supabase.rpc('admin_chat_send', { p_text: txt, p_reply_to: reply });
      if (error) { showErr(error.message); return; }
      await loadChat();
    } catch (e) { showErr('Ошибка: ' + (e as Error).message); }
    finally { setChatBusy(false); }
  }

  function mentionUser(username: string) {
    setChatText(prev => prev + '@' + username + ' ');
  }

  // Highlight @mentions in message text
  function renderText(text: string) {
    return text.split(/(@\w+)/g).map((part, i) =>
      part.startsWith('@') && part.length > 1
        ? <Link key={i} to={`/u/${part.slice(1)}`} className="text-amber-400 font-semibold hover:underline cursor-pointer">{part}</Link>
        : part
    );
  }

  // Scroll to and highlight a specific message
  const [highlightId, setHighlightId] = useState<string | null>(null);
  function jumpToMessage(msgId: string) {
    setHighlightId(msgId);
    setTimeout(() => setHighlightId(null), 3000);
    document.getElementById('msg-' + msgId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  useEffect(() => {
    if (!dropdown) return;
    const h = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('[data-dropdown]')) return;
      setDropdown(null);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [dropdown]);

  if (!isMod) return <div className="card">Доступ только для модераторов и выше.</div>;

  const filtered = users.filter((u) =>
    (u.username ?? '').toLowerCase().includes(q.toLowerCase()) ||
    u.display_name.toLowerCase().includes(q.toLowerCase()) ||
    (u.email ?? '').toLowerCase().includes(q.toLowerCase()));

  const roleOptions = (current: string) => {
    const opts: { role: string; label: string; color: string }[] = [
      { role: 'user', label: '👤 Юзер', color: 'bg-slate-700/50 text-slate-300' },
      { role: 'vip', label: '⭐ VIP', color: 'bg-amber-500 text-black' },
      { role: 'moderator', label: '🔰 Модер', color: 'bg-blue-600 text-white' },
    ];
    if (isCreator) opts.push({ role: 'admin', label: '⚡ Админ', color: 'bg-purple-600 text-white' });
    return opts.filter(o => o.role !== current);
  };

  return (
    <div className="flex gap-4 flex-col lg:flex-row">
      <div className="flex-1 flex flex-col gap-4 min-w-0">
        <div className="card">
          <div className="font-display text-rose text-xl mb-1">👑 Панель управления</div>
          <p className="text-blush/60 text-sm">
            Пользователей: {users.length} &middot; Роль: <span className="text-lilac font-semibold">{ROLE_ICON[myRole]} {ROLE_LABEL[myRole]}</span>
          </p>
          {err && <div className="text-rose text-sm mt-2 animate-pop">{err}</div>}
          {ok && <div className="text-lilac text-sm mt-2 animate-pop">{ok}</div>}
          <div className="flex gap-2 mt-3">
            <input className="input" placeholder="Поиск по логину / имени…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-ghost text-xs px-3 shrink-0" onClick={load}>🔄</button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {filtered.map((u) => {
            const canManage = isAdmin && !u.is_creator && u.id !== user?.id;

            return (
              <div key={u.id} className={`card flex flex-wrap items-center gap-x-3 gap-y-2 ${u.banned ? 'opacity-60 ring-1 ring-rose/40' : ''}`}>
                <Link to={`/u/${encodeURIComponent(u.username || u.display_name)}`}
                  className="flex items-center gap-2 min-w-[120px] hover:text-rose transition" title="Открыть профиль">
                  <span className="text-lg shrink-0">{u.name_emoji || '👤'}</span>
                  <span className="font-semibold truncate text-sm">{u.username || u.display_name}</span>
                </Link>

                {/* Роль */}
                <button
                  className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition ${canManage ? 'cursor-pointer hover:brightness-110' : ''} ${ROLE_COLORS[u.role] || 'bg-slate-700/50 text-slate-300'}`}
                  onClick={(e) => {
                    if (!canManage) return;
                    if (dropdown?.userId === u.id && dropdown?.kind === 'role') { setDropdown(null); return; }
                    setDropdown({ userId: u.id, kind: 'role', btnRect: e.currentTarget.getBoundingClientRect() });
                  }}
                >
                  {ROLE_ICON[u.role] && <span className="mr-0.5">{ROLE_ICON[u.role]}</span>}
                  {ROLE_LABEL[u.role] || u.role}
                  {canManage && <span className="ml-1 opacity-60">▾</span>}
                </button>

                {u.banned && u.banned_until && (
                  <span className="text-rose text-[11px]">🚫 до {new Date(u.banned_until).toLocaleDateString()}</span>
                )}
                {u.role === 'vip' && u.vip_until && (
                  <span className="text-amber-400 text-[11px]">⭐ до {new Date(u.vip_until).toLocaleDateString()}</span>
                )}
                {u.muted_until && new Date(u.muted_until) > new Date() && (
                  <span className="text-yellow-400 text-[11px]">🔇 до {new Date(u.muted_until).toLocaleTimeString()}</span>
                )}
                {isAdmin && u.email && (
                  <span className="text-slate-400 text-[11px] truncate max-w-[140px] hidden sm:inline">{u.email}</span>
                )}
                {isCreator && u.consent_ip && (
                  <span className="text-slate-400 text-[11px] font-mono" title={u.consent_at ? `Регистрация: ${new Date(u.consent_at).toLocaleString()}` : 'IP при регистрации'}>
                    🌐 {u.consent_ip}
                  </span>
                )}

                {canManage && (
                  <div className="flex items-center gap-1 ml-auto">
                    {/* Эмодзи кнопка */}
                    <button
                      className="btn-ghost text-sm px-2 py-1 rounded-lg"
                      onClick={(e) => {
                        if (dropdown?.userId === u.id && dropdown?.kind === 'emoji') { setDropdown(null); return; }
                        setDropdown({ userId: u.id, kind: 'emoji', btnRect: e.currentTarget.getBoundingClientRect() });
                      }}
                    >{u.name_emoji || '😶'}</button>

                    {u.banned ? (
                      <button className="btn text-[11px] px-2.5 py-1 rounded-lg" onClick={() => doUnban(u)}>Разбан</button>
                    ) : (
                      <button className="btn-ghost text-[11px] px-2.5 py-1 rounded-lg text-rose border-rose/30"
                        onClick={() => setModal({ type: 'ban', userId: u.id, label: u.username || u.display_name })}>🚫 Бан</button>
                    )}
                    {/* Мут — модератор+ */}
                    {isMod && (u.muted_until && new Date(u.muted_until) > new Date() ? (
                      <button className="btn-ghost text-[11px] px-2 py-1 rounded-lg text-yellow-400" onClick={() => doUnmute(u)}>🔊</button>
                    ) : (
                      <button className="btn-ghost text-[11px] px-2 py-1 rounded-lg text-yellow-400/50" onClick={() => doMute(u)}>🔇</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Дропдаун ролей */}
      {dropdown?.kind === 'role' && (() => {
        const r = dropdown.btnRect;
        return (
          <div data-dropdown
            className="fixed z-[100] card py-1 min-w-[140px] shadow-2xl animate-pop"
            style={{ top: Math.min(r.bottom + 4, window.innerHeight - 200), left: r.left }}>
            {roleOptions(users.find(x => x.id === dropdown.userId)?.role || 'user').map(o => (
              <button key={o.role} className={`block w-full text-center px-3 py-2 text-sm rounded-lg mx-1 mb-0.5 transition hover:brightness-110 ${o.color}`}
                onMouseDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); doSetRole(users.find(x => x.id === dropdown.userId)!, o.role); }}>
                {o.label}
              </button>
            ))}
          </div>
        );
      })()}

      {/* Эмодзи пикер — появляется прямо над кнопкой */}
      {dropdown?.kind === 'emoji' && (() => {
        const r = dropdown.btnRect;
        const pickerW = 290;
        const left = Math.max(8, Math.min(r.left + r.width / 2 - pickerW / 2, window.innerWidth - pickerW - 8));
        const top = Math.max(8, r.top - 220);
        return (
          <div data-dropdown
            className="fixed z-[100] card p-2.5 shadow-2xl animate-pop"
            style={{ top, left, width: pickerW }}>
            <div className="flex flex-wrap gap-1.5 justify-center">
              {ALL_EMOJI.map((e, i) => (
                <button key={i}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-xl transition-all duration-150 ease-out
                    hover:scale-[1.55] hover:z-10 hover:shadow-lg hover:shadow-rose/40 hover:bg-rose/15"
                  onMouseDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); doSetEmoji(users.find(x => x.id === dropdown.userId)!, e); }}
                >{e || '✕'}</button>
              ))}
            </div>
          </div>
        );
      })()}

      {isMod && (
        <div className="card w-full lg:w-80 flex flex-col min-h-0 lg:h-[calc(100vh-5rem)] lg:sticky lg:top-20 pr-1">
          <div className="font-display text-rose text-sm mb-2">🔰 Чат админов</div>
          {pinned.length > 0 && (
            <div className="flex flex-col gap-1 mb-2 max-h-32 overflow-y-auto">
              {pinned.map((p: any) => (
                <div key={p.id} className={`text-xs rounded-lg px-2 py-1 flex items-start gap-1.5 ${p.highlight === 'red' ? 'bg-rose/20 ring-1 ring-rose/50' : p.highlight === 'gold' ? 'bg-amber-500/15 ring-1 ring-amber-400/50' : 'bg-rose/10'}`}>
                  <span className="text-rose/60 shrink-0">📌</span>
                  <div className="flex-1 min-w-0"><span className="text-rose/80 font-semibold">{p.sender_name}:</span> <span className="text-blush/70">{p.message_text}</span></div>
                  <button className="text-rose/50 hover:text-rose text-[10px] shrink-0" onClick={() => unpinAdminMsg(p.id)}>✕</button>
                </div>
              ))}
            </div>
          )}
          <div className="flex-1 overflow-y-auto flex flex-col gap-2 text-sm mb-2 -mr-3 pr-1">
            {chat.map((m) => {
              const ava = chatAvatars[m.sender_id];
              const myLogin = user?.username || user?.displayName || '';
              const isMentioned = myLogin && m.text.includes('@' + myLogin);
              const isOther = m.sender_id !== user?.id;
              const isAll = /@(all|everyone)\b/i.test(m.text);
              return (
                <div key={m.id} id={'msg-' + m.id}
                  className={`group flex items-end gap-2 max-w-[90%] ${m.sender_id === user?.id ? 'self-end flex-row-reverse' : 'self-start'} 
                    transition-all duration-500 ${highlightId === m.id ? 'ring-2 ring-amber-400 rounded-xl' : ''} ${isAll ? 'ring-1 ring-amber-400/60 rounded-xl' : ''}`}
                >
                  {ava
                    ? <img src={ava} alt="" className="w-6 h-6 rounded-full object-cover ring-1 ring-rose/30 shrink-0" />
                    : <div className="w-6 h-6 rounded-full bg-lilac/20 shrink-0 flex items-center justify-center text-[10px] text-lilac/50">?</div>
                  }
                  <div className={`rounded-2xl px-3 py-1.5 ${m.highlight === 'red' ? 'bg-rose/25 ring-1 ring-rose/70' : m.highlight === 'gold' ? 'bg-amber-500/20 ring-1 ring-amber-400/70' : m.sender_id === user?.id ? 'bg-rose/15' : 'bg-night'} ${isMentioned ? 'ring-1 ring-amber-400/50' : ''} ${isAll ? 'ring-1 ring-amber-400/60' : ''}`}>
                    <div className="flex items-center gap-2">
                      <button className="text-[10px] font-semibold hover:underline cursor-pointer"
                        onClick={() => mentionUser(m.display_name)}>
                        <GradientName name={m.display_name} color={chatColors[m.sender_id]} />
                      </button>
                      {isMentioned && <span className="text-[10px] text-amber-400" title="Вас упомянули">@</span>}
                      <button className="text-[10px] text-blush/30 opacity-0 group-hover:opacity-100 transition hover:text-rose"
                        onClick={() => setReplyTo(m)} title="Ответить">↩</button>
                      {isMod && (
                        <span className="opacity-0 group-hover:opacity-100 transition flex gap-1 ml-1">
                          <button className="text-[9px] text-rose/50 hover:text-rose" onClick={() => highlightAdminMsg(m, 'red')} title="Выделить красным">🔴</button>
                          <button className="text-[9px] text-amber-400/50 hover:text-amber-400" onClick={() => highlightAdminMsg(m, 'gold')} title="Выделить золотым">🟡</button>
                          <button className="text-[9px] text-blush/40 hover:text-blush" onClick={() => pinAdminMsg(m)} title="Закрепить">📌</button>
                          {isOther && (
                            <button className="text-[10px] text-yellow-400/70 hover:text-yellow-400"
                              onClick={() => doMute(users.find(u => u.id === m.sender_id)!)}
                              title="Замутить">🔇</button>
                          )}
                        </span>
                      )}
                    </div>
                    {m.reply_to && (
                      <button onClick={() => jumpToMessage(m.reply_to!)}
                        className="block w-full text-left border-l-2 border-rose/50 pl-1.5 my-0.5 text-[11px] text-blush/50 hover:text-blush/80 transition truncate"
                        title="Перейти к сообщению">
                        ↪ <span className="text-rose/70">{m.reply_name}</span>: {(m.reply_text ?? '').slice(0, 60)}
                      </button>
                    )}
                    <div className="whitespace-pre-wrap break-words text-[13px] leading-snug">{renderText(m.text)}</div>
                  </div>
                </div>
              );
            })}
            <div ref={chatBottom} />
          </div>
          {replyTo && (
            <div className="flex items-center gap-2 text-[11px] text-blush/50 bg-night/50 rounded-lg px-2 py-1 mb-1">
              ↪ ответ на: {replyTo.display_name}
              <button className="text-rose ml-auto" onClick={() => setReplyTo(null)}>✕</button>
            </div>
          )}
          <form onSubmit={sendChat} className="flex gap-2">
            <input className="input text-xs" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Сообщение…" disabled={chatBusy} />
            <button className="btn text-xs px-3" disabled={chatBusy}>➤</button>
          </form>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onMouseDown={() => setModal(null)}>
          <div className="card max-w-sm w-full mx-4 animate-pop" onMouseDown={(e) => e.stopPropagation()}>
            <div className="font-display text-rose text-lg mb-1">
              {modal.type === 'ban' ? '🚫 Забанить' : modal.type === 'mute' ? '🔇 Замутить' : '⭐ Выдать VIP'}
            </div>
            <p className="text-blush/70 text-sm mb-3">{modal.label}</p>
            <label className="text-blush/60 text-xs">{modal.type === 'mute' ? 'Срок (минут)' : 'Срок (дней)'}</label>
            <input
              className="input mt-1 mb-3"
              type="number" min={1} max={modal.type === 'mute' ? 10080 : (modal.type === 'ban' && !isCreator ? 180 : 36500)}
              value={modalDays} onChange={(e) => setModalDays(e.target.value)}
              autoFocus
              placeholder={modal.type === 'mute' ? '60' : '30'}
              onKeyDown={(e) => { if (e.key === 'Enter') modal.type === 'ban' ? doBan() : modal.type === 'mute' ? doConfirmMute() : doGrantVip(); }}
            />
            <div className="flex gap-2 justify-end">
              <button className="btn-ghost text-sm" onMouseDown={() => setModal(null)}>Отмена</button>
              <button className="btn text-sm" disabled={modalBusy}
                onMouseDown={() => modal.type === 'ban' ? doBan() : modal.type === 'mute' ? doConfirmMute() : doGrantVip()}>
                {modal.type === 'ban' ? 'Забанить' : modal.type === 'mute' ? 'Замутить' : 'Выдать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Вход в панель защищён 2FA (Google Authenticator) — только для сотрудников.
export default function Admin() {
  const { user } = useSession();
  const isStaff = !!(user?.isCreator || user?.role === 'admin' || user?.role === 'moderator');
  if (!isStaff) return <AdminPanel />; // не-сотрудник увидит «доступ запрещён» внутри
  return <TwoFactorGate><AdminPanel /></TwoFactorGate>;
}
