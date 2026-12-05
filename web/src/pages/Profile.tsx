import { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import AvatarEditor from '../components/AvatarEditor';
import {
  avatarUrl, getPublicProfile, updateMyProfile, requestFriend, getFriendshipStatus,
  type PublicProfile, type FriendStatus,
} from '../lib/data';
import GradientName from '../components/GradientName';

// Поддерживаемые соцсети: ключ → подпись, иконка, базовый URL (для хэндла).
const SOCIALS: { key: string; label: string; icon: string; base: string; ph: string }[] = [
  { key: 'telegram',  label: 'Telegram',  icon: '✈️', base: 'https://t.me/',          ph: '@username' },
  { key: 'instagram', label: 'Instagram', icon: '📷', base: 'https://instagram.com/',  ph: 'username' },
  { key: 'vk',        label: 'VK',        icon: '🟦', base: 'https://vk.com/',         ph: 'id или короткое имя' },
  { key: 'tiktok',    label: 'TikTok',    icon: '🎵', base: 'https://tiktok.com/@',    ph: 'username' },
  { key: 'youtube',   label: 'YouTube',   icon: '▶️', base: 'https://youtube.com/@',   ph: 'канал' },
  { key: 'discord',   label: 'Discord',   icon: '🎮', base: '',                        ph: 'username#0000' },
  { key: 'website',   label: 'Сайт',      icon: '🌐', base: '',                        ph: 'https://…' },
];

const ROLE_BADGE: Record<string, { icon: string; label: string; cls: string }> = {
  creator:   { icon: '👑', label: 'Создатель', cls: 'bg-rose text-white' },
  admin:     { icon: '⚡', label: 'Админ',     cls: 'bg-purple-600 text-white' },
  moderator: { icon: '🔰', label: 'Модератор', cls: 'bg-blue-600 text-white' },
  vip:       { icon: '⭐', label: 'VIP',        cls: 'bg-amber-500 text-black' },
};

function socialHref(key: string, val: string): string {
  const v = val.trim();
  if (/^https?:\/\//i.test(v)) return v;
  const net = SOCIALS.find((s) => s.key === key);
  if (net?.base) return net.base + v.replace(/^@/, '');
  return v; // discord/website без базы — оставляем как есть
}

export default function Profile() {
  const { login } = useParams<{ login?: string }>();
  const { user, refreshMe } = useSession();
  const myLogin = user?.username ?? user?.displayName;
  const isOwn = !login || login.toLowerCase() === (myLogin ?? '').toLowerCase();

  if (isOwn) return <OwnProfile />;
  return <ViewProfile login={login!} myLogin={myLogin} refreshMe={refreshMe} />;
}

// ── Редактирование своего профиля ──────────────────────────────────────────────
function OwnProfile() {
  const { user, refreshMe } = useSession();
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [socials, setSocials] = useState<Record<string, string>>(user?.socials ?? {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setDisplayName(user?.displayName ?? '');
    setBio(user?.bio ?? '');
    setSocials(user?.socials ?? {});
  }, [user]);

  async function save() {
    setBusy(true); setMsg('');
    try {
      // Пустые соцсети не храним.
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(socials)) if (v.trim()) clean[k] = v.trim();
      await updateMyProfile({ display_name: displayName, bio, socials: clean });
      await refreshMe();
      setMsg('Сохранено ✓');
    } catch (e) { setMsg('Ошибка: ' + (e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-4">
      <div className="card flex items-center gap-4">
        <AvatarEditor size={96} />
        <div className="flex-1 min-w-0">
          <div className="text-blush/60 text-sm mb-1">Отображаемое имя</div>
          <input className="input" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} />
          <div className="text-blush/40 text-xs mt-1">Логин: {user?.username ?? '—'} · нажми на фото, чтобы сменить аватар</div>
        </div>
      </div>

      <div className="card flex flex-col gap-2">
        <div className="text-blush/70 text-sm">О себе</div>
        <textarea className="input min-h-[90px] resize-y" maxLength={500} placeholder="Расскажи о себе…"
          value={bio} onChange={(e) => setBio(e.target.value)} />
        <div className="text-blush/30 text-xs text-right">{bio.length}/500</div>
      </div>

      <div className="card flex flex-col gap-2">
        <div className="text-blush/70 text-sm">Соцсети</div>
        {SOCIALS.map((s) => (
          <label key={s.key} className="flex items-center gap-2">
            <span className="w-7 text-center text-lg shrink-0">{s.icon}</span>
            <span className="w-20 text-blush/60 text-sm shrink-0">{s.label}</span>
            <input className="input" placeholder={s.ph} value={socials[s.key] ?? ''}
              onChange={(e) => setSocials((p) => ({ ...p, [s.key]: e.target.value }))} />
          </label>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <button className="btn" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить профиль'}</button>
        {msg && <span className="text-blush/70 text-sm">{msg}</span>}
      </div>
    </div>
  );
}

// ── Просмотр чужого профиля ─────────────────────────────────────────────────────
function ViewProfile({ login, myLogin, refreshMe }: { login: string; myLogin?: string | null; refreshMe: () => Promise<void> }) {
  const [p, setP] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [friendMsg, setFriendMsg] = useState('');
  const [status, setStatus] = useState<FriendStatus>('none');

  const load = useCallback(async () => {
    setLoading(true);
    try { setP(await getPublicProfile(login)); } catch { setP(null); }
    setLoading(false);
  }, [login]);
  useEffect(() => { void load(); }, [load]);

  // Реальный статус дружбы (none/outgoing/incoming/friends) + пересчёт по событию
  // (например, собеседник отклонил заявку → кнопка снова станет активной).
  const loadStatus = useCallback(async () => {
    if (!p?.id) return;
    try { setStatus(await getFriendshipStatus(p.id)); } catch { /* */ }
  }, [p?.id]);
  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => {
    const h = () => void loadStatus();
    window.addEventListener('twynell:friends-changed', h);
    const t = setInterval(() => void loadStatus(), 15000);
    return () => { window.removeEventListener('twynell:friends-changed', h); clearInterval(t); };
  }, [loadStatus]);

  async function addFriend() {
    if (status === 'outgoing' || status === 'friends') return;
    setFriendMsg('');
    try {
      const st = await requestFriend(login);          // при встречной заявке — примет
      setStatus(st === 'accepted' ? 'friends' : 'outgoing');
      setFriendMsg(st === 'accepted' ? 'Теперь вы друзья! 🎉' : 'Заявка отправлена.');
      window.dispatchEvent(new CustomEvent('twynell:friends-changed'));
    } catch (e) {
      setFriendMsg((e as Error).message.includes('not found') ? 'Пользователь не найден.' : 'Ошибка.');
    }
  }

  if (loading) return <div className="card text-blush/60">Загрузка профиля…</div>;
  if (!p) return <div className="card">Профиль «{login}» не найден.</div>;

  const badge = ROLE_BADGE[p.role];
  const url = avatarUrl(p.avatar_path);
  const filled = SOCIALS.filter((s) => p.socials?.[s.key]?.trim());

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-4">
      <div className="card flex items-center gap-4">
        <div className="rounded-full ring-2 ring-rose overflow-hidden shrink-0 w-24 h-24">
          {url ? <img src={url} alt="" className="w-full h-full object-cover" />
               : <div className="w-full h-full grid place-items-center bg-dusk text-4xl">🙂</div>}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-display text-rose text-2xl flex items-center gap-1">{p.name_emoji ? p.name_emoji + ' ' : ''}<GradientName name={p.display_name} color={p.name_color} className="text-2xl" /></span>
            {badge && <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${badge.cls}`}>{badge.icon} {badge.label}</span>}
          </div>
          {p.username && <div className="text-blush/50 text-sm">@{p.username}</div>}
          {p.inviter_username && (
            <div className="text-blush/30 text-xs mt-1">Заинвайтил: <Link to={`/u/${p.inviter_username}`} className="text-lilac hover:underline">@{p.inviter_username}</Link></div>
          )}
        </div>
      </div>

      {p.bio && <div className="card whitespace-pre-wrap text-blush/90">{p.bio}</div>}

      {filled.length > 0 && (
        <div className="card flex flex-col gap-2">
          <div className="text-blush/70 text-sm">Соцсети</div>
          <div className="flex flex-wrap gap-2">
            {filled.map((s) => (
              <a key={s.key} href={socialHref(s.key, p.socials[s.key] ?? '')} target="_blank" rel="noreferrer"
                className="btn-ghost text-sm flex items-center gap-1">
                <span>{s.icon}</span> {s.label}
              </a>
            ))}
          </div>
        </div>
      )}

      {login.toLowerCase() !== (myLogin ?? '').toLowerCase() && (
        <div className="flex items-center gap-3">
          {status === 'friends' ? (
            <button className="btn-ghost text-sm" disabled>✓ В друзьях</button>
          ) : status === 'outgoing' ? (
            <button className="btn-ghost text-sm" disabled>✓ Заявка отправлена</button>
          ) : status === 'incoming' ? (
            <button className="btn" onClick={addFriend}>✅ Принять заявку</button>
          ) : (
            <button className="btn" onClick={addFriend}>＋ Добавить в друзья</button>
          )}
          <Link to="/friends" className="btn-ghost text-sm">К друзьям</Link>
          {friendMsg && <span className="text-blush/70 text-sm">{friendMsg}</span>}
        </div>
      )}
    </div>
  );
}
