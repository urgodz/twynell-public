import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { listConversationInvites, respondConversationInvite, type ConvInvite } from '../lib/data';
import { listMyFriendRequests, respondFriend, type FriendNotif } from '../lib/data';

/** Колокольчик: заявки в друзья + приглашения в беседы */
export default function NotificationBell() {
  const [invites, setInvites] = useState<ConvInvite[]>([]);
  const [friendReqs, setFriendReqs] = useState<FriendNotif[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try { setInvites(await listConversationInvites()); } catch { /* */ }
    try { setFriendReqs(await listMyFriendRequests()); } catch { /* */ }
  }, []);

  useEffect(() => {
    void load();
    timer.current = setInterval(() => void load(), 15000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [load]);

  async function respondConv(convId: string, accept: boolean) {
    setBusy(convId);
    try { await respondConversationInvite(convId, accept); setInvites((cur) => cur.filter((i) => i.conversation_id !== convId)); window.dispatchEvent(new CustomEvent('twynell:conversations-changed')); } catch { /* */ }
    setBusy('');
  }

  async function respondFriendReq(reqId: string, accept: boolean) {
    setBusy(reqId);
    try {
      await respondFriend(reqId, accept);
      setFriendReqs((cur) => cur.filter((r) => r.id !== reqId));
      if (accept) window.dispatchEvent(new CustomEvent('twynell:friends-changed'));
    } catch { /* */ }
    setBusy('');
  }

  const incomingFR = friendReqs.filter(r => r.kind === 'incoming');
  const outgoingFR = friendReqs.filter(r => r.kind === 'outgoing');
  const count = invites.length + incomingFR.length;

  return (
    <div className="relative">
      <button className="w-9 h-9 grid place-items-center rounded-lg text-blush hover:bg-lilac/10 transition shrink-0 relative text-base" onClick={() => setOpen((o) => !o)} title="Уведомления">
        🔔
        {count > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose text-night text-[10px] font-bold grid place-items-center animate-pop">
            {count}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute top-full right-0 mt-1 z-40 card p-2 shadow-2xl animate-pop w-80 max-h-[70vh] overflow-y-auto">
            {/* Заявки в друзья */}
            {incomingFR.length > 0 && (
              <>
                <div className="text-amber-400 text-xs font-semibold mb-1">Заявки в друзья</div>
                {incomingFR.map((r) => (
                  <div key={r.id} className="bg-night/50 rounded-lg p-2 text-sm mb-1.5">
                    <div className="text-blush font-semibold">👤 {r.other_display_name}</div>
                    <div className="text-blush/40 text-xs mb-1.5">@{r.other_login}</div>
                    <div className="flex gap-2">
                      <button className="btn text-xs px-3 py-1" disabled={busy === r.id} onClick={() => respondFriendReq(r.id, true)}>Принять</button>
                      <button className="btn-ghost text-xs px-3 py-1" disabled={busy === r.id} onClick={() => respondFriendReq(r.id, false)}>Отклонить</button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {/* Исходящие заявки */}
            {outgoingFR.length > 0 && (
              <>
                <div className="text-blush/50 text-xs font-semibold mb-1 mt-1">Исходящие заявки</div>
                {outgoingFR.map((r) => (
                  <div key={r.id} className="bg-night/30 rounded-lg p-1.5 text-xs text-blush/50 flex items-center gap-2">
                    <span>⏳</span>
                    <Link to={`/u/${r.other_login}`} className="text-lilac hover:underline truncate" onClick={() => setOpen(false)}>@{r.other_login}</Link>
                    <span className="text-blush/30 ml-auto">ожидает</span>
                  </div>
                ))}
              </>
            )}
            {/* Приглашения в беседы */}
            {invites.length > 0 && (
              <>
                <div className="text-blush/50 text-xs font-semibold mb-1 mt-2">Беседы</div>
                {invites.map((i) => (
                  <div key={i.conversation_id} className="bg-night/50 rounded-lg p-2 text-sm mb-1.5">
                    <div className="text-blush font-semibold truncate">💬 {i.title}</div>
                    <div className="text-blush/40 text-xs mb-1.5">от {i.inviter_name ?? 'друга'}</div>
                    <div className="flex gap-2">
                      <button className="btn text-xs px-3 py-1" disabled={busy === i.conversation_id} onClick={() => respondConv(i.conversation_id, true)}>Принять</button>
                      <button className="btn-ghost text-xs px-3 py-1" disabled={busy === i.conversation_id} onClick={() => respondConv(i.conversation_id, false)}>Отклонить</button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {count === 0 && invites.length === 0 && (
              <div className="text-blush/40 text-xs py-2 text-center">Нет новых уведомлений</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
