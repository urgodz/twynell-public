import { Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSession } from './lib/session';
import { useSettings } from './lib/settings';
import { supabase } from './lib/supabase';
import { unreadCounts } from './lib/data';
import Login from './pages/Login';
import Home from './pages/Home';
import Logo from './components/Logo';
import HeartsBackground from './components/HeartsBackground';
import PingListener from './components/PingListener';
import GradientName, { NAME_GRADIENTS, GRADIENT_LABELS } from './components/GradientName';
import NotificationBell from './components/NotificationBell';
import { useTheme, THEMES } from './lib/theme';

// Убираем отдельный ThemeSwitcher — темы теперь в общем дропдауне.

// Тяжёлые страницы грузим лениво — меньше стартовый бандл, быстрее первый вход.
// (WatchRoom тянет hls.js — особенно важно вынести.)
const Album = lazy(() => import('./pages/Album'));
const Messenger = lazy(() => import('./pages/Messenger'));
const WatchRoom = lazy(() => import('./pages/WatchRoom'));
const Friends = lazy(() => import('./pages/Friends'));
const Couple = lazy(() => import('./pages/Couple'));
const Profile = lazy(() => import('./pages/Profile'));
const Admin = lazy(() => import('./pages/Admin'));
const Download = lazy(() => import('./pages/Download'));
const Settings = lazy(() => import('./pages/Settings'));

const ALL_EMOJI = ['', '👑', '⭐', '💎', '🔥', '😈', '🐺', '🌹', '🦄', '🎀', '⚡', '🔰', '🌸', '💫', '✨', '🍀', '🌙', '🐉', '🦊', '🐱', '💀', '👻', '🤖', '🐲', '🦋', '🌈', '💜', '🪐', '🍒'];

function Spinner() {
  return <div className="grid place-items-center py-20"><div className="animate-heartbeat text-rose text-4xl">♥</div></div>;
}

function Nav({ unread = 0 }: { unread?: number }) {
  const { logout, user, refreshMe } = useSession();
  const { settings } = useSettings();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [unifiedOpen, setUnifiedOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const isVipPlus = user && (user.role === 'vip' || user.role === 'moderator' || user.role === 'admin' || user.isCreator);
  const isStaff = user?.isCreator || user?.role === 'admin' || user?.role === 'moderator';

  async function pickEmoji(emoji: string) {
    setEmojiOpen(false);
    if (!user) return;
    const { error } = await supabase.rpc('admin_set_emoji', { p_user: user.id, p_emoji: emoji });
    if (!error) await refreshMe();
  }

  async function pickColor(colorId: string) {
    setColorOpen(false);
    if (!user) return;
    const { error } = await supabase.rpc('set_name_color', { p_color: colorId });
    if (!error) await refreshMe();
  }

  const hasDev = user?.isCreator || user?.role === 'creator';

  const link = ({ isActive }: { isActive: boolean }) =>
    `px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
      isActive ? 'bg-rose text-night shadow-lg' : 'text-blush hover:bg-lilac/10'
    }`;

  const tabs = (
    <>
      <NavLink to="/" className={link} end>🏠<span className="hidden sm:inline ml-1">Главная</span></NavLink>
      {settings.showWatch && <NavLink to="/watch" className={link}>🎬<span className="hidden sm:inline ml-1">Просмотр</span></NavLink>}
      {settings.showFriends && <NavLink to="/friends" className={link}>👥<span className="hidden sm:inline ml-1">Друзья</span></NavLink>}
      {settings.showCouple && <NavLink to="/couple" className={link}>💞<span className="hidden md:inline ml-1">Пара</span></NavLink>}
      <NavLink to="/album" className={link}>🖼<span className="hidden md:inline ml-1">Альбом</span></NavLink>
      <NavLink to="/chat" className={link}>💬<span className="hidden sm:inline ml-1">Чат</span>{unread > 0 && <span className="ml-1 bg-rose text-night text-[10px] font-bold rounded-full px-1.5 align-middle">{unread > 99 ? '99+' : unread}</span>}</NavLink>
      {isStaff && <NavLink to="/admin" className={link}>👑<span className="hidden md:inline ml-1">Панель</span></NavLink>}
      <NavLink to="/download" className={link}>📥<span className="hidden md:inline ml-1">Скачать</span></NavLink>
    </>
  );

  // Мобильные вкладки: иконка + подпись, отдельная прокручиваемая строка (всегда видны).
  const mlink = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition shrink-0 ${
      isActive ? 'bg-rose text-night shadow' : 'text-blush bg-lilac/5 hover:bg-lilac/10'
    }`;
  const mobileTabs = (
    <>
      <NavLink to="/" className={mlink} end>🏠 Главная</NavLink>
      {settings.showWatch && <NavLink to="/watch" className={mlink}>🎬 Просмотр</NavLink>}
      {settings.showFriends && <NavLink to="/friends" className={mlink}>👥 Друзья</NavLink>}
      {settings.showCouple && <NavLink to="/couple" className={mlink}>💞 Пара</NavLink>}
      <NavLink to="/album" className={mlink}>🖼 Альбом</NavLink>
      <NavLink to="/chat" className={mlink}>💬 Чат{unread > 0 && <span className="ml-0.5 bg-rose text-night text-[9px] font-bold rounded-full px-1">{unread > 9 ? '9+' : unread}</span>}</NavLink>
      {isStaff && <NavLink to="/admin" className={mlink}>👑 Панель</NavLink>}
      <NavLink to="/download" className={mlink}>📥 Скачать</NavLink>
    </>
  );
  // Единый размер для иконок-кнопок справа (тема/настройки/выход) — чтобы не были разнокалиберными.
  const iconBtn = 'w-9 h-9 grid place-items-center rounded-lg text-blush hover:bg-lilac/10 transition shrink-0';

  return (
    <nav className="safe-top safe-x flex flex-col gap-1.5 px-2 sm:px-3 pb-1.5 sm:pb-2 mb-2 bg-dusk/80 backdrop-blur-md sticky top-0 z-20 border-b border-lilac/10">
      <div className="flex items-center gap-1">
        <div className="mr-1 sm:mr-2 shrink-0"><Logo size={28} /></div>

        {/* Desktop tabs */}
        <div className="hidden lg:flex items-center gap-1">{tabs}</div>

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
        {user && <NotificationBell />}
        {/* Унифицированный дропдаун: темы + профиль (эмодзи + цвет ника) */}
        <div className="relative">
          <button className={iconBtn} onClick={() => setUnifiedOpen(!unifiedOpen)} title="Темы и оформление">
            <span className="inline-block w-4 h-4 rounded-full ring-1 ring-white/20" style={{ background: THEMES.find(t => t.id === theme)?.swatch ?? '#888' }} />
          </button>
          {unifiedOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setUnifiedOpen(false)} />
              <div className="absolute top-full right-0 mt-1 z-40 card p-3 shadow-2xl animate-pop" style={{ width: '260px', maxHeight: '80vh', overflowY: 'auto' }}>
                {/* Цветовые темы */}
                <div className="text-blush/50 text-[10px] font-semibold mb-2">ЦВЕТОВЫЕ ТЕМЫ</div>
                <div className="flex flex-col gap-0.5 mb-3">
                  {THEMES.map((t) => (
                    <button key={t.id} onClick={() => { setTheme(t.id); setUnifiedOpen(false); }}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-sm ${t.id === theme ? 'bg-rose/20' : 'hover:bg-lilac/10'}`}>
                      <span className="inline-block w-4 h-4 rounded-full ring-1 ring-white/20 shrink-0" style={{ background: t.swatch }} />
                      {t.name}
                      {t.id === theme && <span className="ml-auto text-rose text-xs">✓</span>}
                    </button>
                  ))}
                </div>
                <div className="border-t border-lilac/10 my-2" />
                {/* Профиль: эмодзи + цвет ника */}
                <div className="text-blush/50 text-[10px] font-semibold mb-2">ПРОФИЛЬ</div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {ALL_EMOJI.map((e, i) => (
                    <button key={i} className="w-8 h-8 flex items-center justify-center rounded-lg text-lg transition hover:scale-[1.3] hover:bg-rose/15"
                      onMouseDown={(ev) => { ev.preventDefault(); pickEmoji(e); setUnifiedOpen(false); }}>{e || '✕'}</button>
                  ))}
                </div>
                {isVipPlus && <div className="border-t border-lilac/10 my-2" />}
                {isVipPlus && (
                  <div className="flex flex-col gap-1">
                    {['g1','g2','g3','g4','g5',...(hasDev ? ['dev'] : [])].map(id => (
                      <button key={id} className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-rose/15 text-sm"
                        onMouseDown={(ev) => { ev.preventDefault(); pickColor(id); setUnifiedOpen(false); }}>
                        <GradientName name={GRADIENT_LABELS[id] || id} color={id} className="text-xs" />
                      </button>
                    ))}
                    <button className="px-2 py-1 rounded-lg hover:bg-lilac/10 text-xs text-blush/50 text-left"
                      onMouseDown={(ev) => { ev.preventDefault(); pickColor(''); setUnifiedOpen(false); }}>✕ Обычный</button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        <NavLink to="/settings" className={iconBtn} title="Настройки">⚙</NavLink>
        <button onClick={logout} className={iconBtn} title="Выйти">⎋</button>
        {/* Большая аватарка — в крайнем правом углу */}
        {user && (
          <NavLink to="/profile" className="shrink-0 ml-0.5" title="Мой профиль">
            {user.avatarUrl
              ? <img src={user.avatarUrl} alt="" className="w-10 h-10 rounded-full object-cover ring-2 ring-rose" />
              : <span className="w-10 h-10 rounded-full grid place-items-center bg-night ring-2 ring-rose text-lg">{user.nameEmoji || '🙂'}</span>}
          </NavLink>
        )}
        </div>
      </div>

      {/* Мобильная строка вкладок — всегда видна, прокручивается вбок */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto scrollbar-none hscroll -mx-2 px-2 pb-0.5">
        {mobileTabs}
      </div>
    </nav>
  );
}

export default function App() {
  const { user, loading } = useSession();
  const { settings } = useSettings();
  const location = useLocation();
  const isWatch = location.pathname === '/watch';
  const [chatUnread, setChatUnread] = useState(0);
  const [toast, setToast] = useState('');
  const navigate = useNavigate();

  // Свайп между разделами с «живым» сдвигом страницы за пальцем (эффект карусели).
  // Направление СТАНДАРТНОЕ: свайп влево → следующий (вперёд), вправо → предыдущий (назад).
  const swipeOrder = ['/', settings.showWatch && '/watch', settings.showFriends && '/friends',
    settings.showCouple && '/couple', '/album', '/chat'].filter(Boolean) as string[];
  const [dragX, setDragX] = useState(0);
  const drag = useRef<{ x: number; y: number; dir: '' | 'h' | 'v' } | null>(null);
  const dragging = useRef(false);

  function onTouchStart(e: React.TouchEvent) {
    // Свайп между разделами выключаем только ВНУТРИ комнаты просмотра (там горизонтальные
    // жесты управляют стримом). На экране выбора «Просмотра» свайп работает как везде.
    if (document.body.dataset.inRoom === '1') { drag.current = null; return; }
    const t = e.touches[0]; if (!t) return;
    drag.current = { x: t.clientX, y: t.clientY, dir: '' };
  }
  function onTouchMove(e: React.TouchEvent) {
    const d = drag.current; if (!d) return;
    const t = e.touches[0]; if (!t) return;
    const dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (d.dir === '') { if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) d.dir = 'h'; else if (Math.abs(dy) > 12) { d.dir = 'v'; return; } else return; }
    if (d.dir !== 'h') return;
    dragging.current = true;
    const i = swipeOrder.indexOf(location.pathname);
    // у краёв (некуда листать) — сопротивление.
    const atEdge = (dx > 0 && i <= 0) || (dx < 0 && (i < 0 || i >= swipeOrder.length - 1));
    const v = atEdge ? dx * 0.25 : dx;
    const cap = window.innerWidth * 0.9;
    setDragX(Math.max(-cap, Math.min(cap, v)));
  }
  function onTouchEnd(e: React.TouchEvent) {
    const d = drag.current; drag.current = null;
    dragging.current = false;
    if (!d || d.dir !== 'h') { setDragX(0); return; }
    const t = e.changedTouches[0]; const dx = t ? t.clientX - d.x : 0;
    const i = swipeOrder.indexOf(location.pathname);
    setDragX(0);                                       // вернётся плавно (или сменится страница)
    if (i < 0 || Math.abs(dx) < 60) return;
    if (dx < 0 && i < swipeOrder.length - 1) navigate(swipeOrder[i + 1]!);   // влево → следующий
    else if (dx > 0 && i > 0) navigate(swipeOrder[i - 1]!);                  // вправо → предыдущий
  }

  // Непрочитанные по всем чатам: бейдж на вкладке «Чат» + тост о новых сообщениях
  // (заглушённые чаты не учитываем).
  useEffect(() => {
    if (!user) return;
    let prev = -1;
    const poll = async () => {
      try {
        const map = await unreadCounts();
        let muted = new Set<string>();
        try { muted = new Set(JSON.parse(localStorage.getItem('twynell.mutedChats') || '[]')); } catch { /* */ }
        const total = Object.entries(map).reduce((s, [k, n]) => s + (muted.has(k) ? 0 : n), 0);
        if (prev >= 0 && total > prev) { setToast('💬 Новое сообщение'); setTimeout(() => setToast(''), 4000); }
        prev = total; setChatUnread(total);
      } catch { /* */ }
    };
    void poll();
    const t = setInterval(poll, 10000);
    const h = () => void poll();
    window.addEventListener('twynell:chat-read', h);
    return () => { clearInterval(t); window.removeEventListener('twynell:chat-read', h); };
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center">
        <div className="animate-heartbeat text-rose text-5xl">♥</div>
      </div>
    );
  }
  if (!user) return <>{settings?.hearts ? <HeartsBackground /> : null}<Login /></>;

  return (
    <div className="min-h-screen relative">
      {settings.hearts && <HeartsBackground />}
      <PingListener />
      <div className="relative z-10">
        <Nav unread={chatUnread} />
        {/* Просмотр — во всю ширину (чат прижат к правому краю); остальное — адаптивно. */}
        <main onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
          className={isWatch ? 'swipe-area w-full px-2' : 'swipe-area w-full max-w-3xl xl:max-w-5xl 2xl:max-w-7xl mx-auto p-4 xl:p-6'}>
          <Suspense fallback={<Spinner />}>
            {/* key по пути → плавная анимация при смене страницы; transform — «живой» свайп */}
            <div key={location.pathname} className="animate-pageIn"
              style={{ transform: `translateX(${dragX}px)`, transition: dragging.current ? 'none' : 'transform .22s ease', willChange: 'transform' }}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/watch" element={<WatchRoom />} />
              <Route path="/friends" element={<Friends />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/download" element={<Download />} />
              <Route path="/couple" element={<Couple />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/u/:login" element={<Profile />} />
              <Route path="/album" element={<Album />} />
              <Route path="/chat" element={<Messenger />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </div>
          </Suspense>
        </main>
      </div>
      {toast && (
        <div className="fixed bottom-4 left-4 z-50 card px-4 py-2.5 text-sm text-blush shadow-2xl animate-slideUp">{toast}</div>
      )}
    </div>
  );
}
