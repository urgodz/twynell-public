import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getFriendsData, requestFriend, respondFriend, type FriendInfo, type FriendReq } from '../lib/data';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';

type Person = FriendInfo;
type Req = FriendReq;

function CreatorPanel() {
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function gen() {
    setBusy(true);
    const { data, error } = await supabase.rpc('generate_invite');
    if (!error && data) setCodes((c) => [data as string, ...c]);
    setBusy(false);
  }
  return (
    <div className="card flex flex-col gap-2 ring-1 ring-rose/40">
      <div className="text-rose font-display">👑 Создатель — инвайт-коды</div>
      <p className="text-blush/60 text-xs">Код позволяет другу зарегистрировать логин из 4 символов.</p>
      <button className="btn self-start" disabled={busy} onClick={gen}>Сгенерировать код</button>
      {codes.map((c) => <div key={c} className="font-mono text-lilac select-all">{c}</div>)}
    </div>
  );
}

export default function Friends() {
  const { user } = useSession();
  const [friends, setFriends] = useState<Person[]>([]);
  const [incoming, setIncoming] = useState<Req[]>([]);
  const [outgoing, setOutgoing] = useState<Req[]>([]);
  const [login, setLogin] = useState('');
  const [msg, setMsg] = useState('');
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    const r = await getFriendsData();
    setFriends(r.friends); setIncoming(r.incoming); setOutgoing(r.outgoing);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (sent) return;
    setMsg('');
    setSent(true);
    try {
      const status = await requestFriend(login);
      setMsg(status === 'accepted' ? 'Уже в друзьях! 🎉' : 'Заявка отправлена.');
      setLogin(''); 
      if (status !== 'accepted') setSent(true);
      else setSent(false);
      await load();
    } catch (err) { setSent(false); setMsg((err as Error).message.includes('not found') ? 'Пользователь с таким логином не найден.' : 'Ошибка.'); }
  }
  async function respond(requestId: string, accept: boolean) {
    await respondFriend(requestId, accept);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      {user?.isCreator && <CreatorPanel />}
      <form onSubmit={add} className="card flex flex-col gap-2">
        <div className="text-blush">Добавить друга по логину</div>
        <div className="flex gap-2">
          <input className="input" placeholder="Логин друга" value={login} onChange={(e) => { if (!sent) setLogin(e.target.value); }} autoCapitalize="none" required disabled={sent} />
          <button className="btn" disabled={sent}>{sent ? '✓ Отправлено' : 'Добавить'}</button>
        </div>
        {msg && <div className="text-blush/70 text-sm">{msg}</div>}
      </form>

      {incoming.length > 0 && (
        <div className="card">
          <div className="text-blush/70 text-sm mb-2">Входящие заявки</div>
          {incoming.map((r) => (
            <div key={r.id} className="flex items-center gap-2 py-1">
              <span>👤 {r.login}</span>
              <button className="btn text-xs ml-auto" onClick={() => respond(r.id, true)}>Принять</button>
              <button className="btn-ghost text-xs" onClick={() => respond(r.id, false)}>Отклонить</button>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="text-blush/70 text-sm mb-2">Друзья ({friends.length})</div>
        {friends.length === 0 && <div className="text-blush/40 text-sm">Пока никого. Добавьте друга по логину.</div>}
        {friends.map((f) => (
          <Link key={f.id} to={`/u/${encodeURIComponent(f.login)}`} className="flex items-center gap-2 py-1 hover:text-rose transition">
            <span className="text-2xl">💞</span>
            <span>{f.login}</span>
            <span className="ml-auto text-blush/40 text-xs">профиль →</span>
          </Link>
        ))}
      </div>

      {outgoing.length > 0 && (
        <div className="card">
          <div className="text-blush/70 text-sm mb-2">Исходящие заявки</div>
          {outgoing.map((r) => <div key={r.id} className="py-1 text-blush/70">⏳ {r.login}</div>)}
        </div>
      )}
    </div>
  );
}
