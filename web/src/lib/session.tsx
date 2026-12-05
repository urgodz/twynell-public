import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase, setRemember } from './supabase';
import { deriveCoupleKey, b64encode } from './crypto';

export interface Couple {
  id: string;
  inviteCode?: string;
  kdfSalt?: string;
  relationshipStartDate?: string | null;
  partner?: { id: string; display_name: string; emoji?: string | null; label?: string | null } | null;
}
export interface User { id: string; email: string; displayName: string; username?: string | null; isCreator?: boolean; nameEmoji?: string | null; nameColor?: string | null; avatarUrl?: string | null; role?: string; bio?: string | null; socials?: Record<string, string>; }

interface SessionValue {
  user: User | null;
  couple: Couple | null;
  coupleKey: CryptoKey | null;
  loading: boolean;
  login: (login: string, password: string, remember?: boolean) => Promise<void>;
  register: (email: string, password: string, username: string, birthDate: string, inviteCode: string, consentIp: string) => Promise<{ needsConfirm: boolean }>;
  createCouple: () => Promise<void>;
  joinCouple: (inviteCode: string) => Promise<void>;
  unlock: (passphrase: string) => Promise<void>;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [couple, setCouple] = useState<Couple | null>(null);
  const [coupleKey, setCoupleKey] = useState<CryptoKey | null>(null);
  const [loading, setLoading] = useState(true);

  const CACHE_KEY = 'twynell_profile';
  // Дедуп параллельных загрузок (mount + onAuthStateChange срабатывают одновременно).
  const inflight = useRef<{ id: string; p: Promise<void> } | null>(null);

  function loadProfileAndCouple(userId: string): Promise<void> {
    if (inflight.current?.id === userId) return inflight.current.p;
    const p = doLoad(userId).finally(() => { if (inflight.current?.id === userId) inflight.current = null; });
    inflight.current = { id: userId, p };
    return p;
  }

  // Один round-trip: профиль + пара + партнёр + настроение (RPC get_my_session).
  // Фолбэк на старый многозапросный путь, если миграция 15 ещё не применена.
  async function doLoad(userId: string) {
    const { data, error } = await supabase.rpc('get_my_session');
    if (error) return doLoadLegacy(userId);
    if (!data) return;
    const profile = (data as any).profile;
    const c = (data as any).couple;
    if (!profile) return;
    if (profile.banned) {
      await supabase.auth.signOut();
      setUser(null); setCouple(null); setCoupleKey(null);
      if (typeof window !== 'undefined') window.alert('Ваш аккаунт заблокирован создателем.');
      return;
    }
    const u = {
      id: profile.id, email: profile.email, displayName: profile.display_name,
      username: profile.username, isCreator: profile.is_creator, nameEmoji: profile.name_emoji, nameColor: profile.name_color, role: profile.role,
      bio: profile.bio, socials: (profile.socials as Record<string, string>) ?? {},
      avatarUrl: profile.avatar_path ? supabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data.publicUrl : null,
    };
    setUser(u);

    if (!c) { setCouple(null); try { localStorage.setItem(CACHE_KEY, JSON.stringify({ u, c: null })); } catch { /* */ } return; }
    const coupleData = {
      id: c.id,
      inviteCode: c.invite_code,
      kdfSalt: c.kdf_salt,
      relationshipStartDate: c.relationship_start_date,
      partner: c.partner ? { id: c.partner.id, display_name: c.partner.display_name, emoji: c.partner.emoji, label: c.partner.label } : null,
    };
    setCouple(coupleData);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ u, c: coupleData })); } catch { /* */ }
  }

  // Старый путь (несколько запросов) — на случай, если RPC get_my_session недоступна.
  async function doLoadLegacy(userId: string) {
    const { data: profile } = await supabase
      .from('profiles').select('id,email,display_name,couple_id,username,is_creator,name_emoji,name_color,banned,avatar_path,role,bio,socials').eq('id', userId).single();
    if (!profile) return;
    if (profile.banned) {
      await supabase.auth.signOut();
      setUser(null); setCouple(null); setCoupleKey(null);
      if (typeof window !== 'undefined') window.alert('Ваш аккаунт заблокирован создателем.');
      return;
    }
    const u = {
      id: profile.id, email: profile.email, displayName: profile.display_name,
      username: profile.username, isCreator: profile.is_creator, nameEmoji: profile.name_emoji, nameColor: profile.name_color, role: profile.role,
      bio: profile.bio, socials: (profile.socials as Record<string, string>) ?? {},
      avatarUrl: profile.avatar_path ? supabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data.publicUrl : null,
    };
    setUser(u);
    if (!profile.couple_id) { setCouple(null); try { localStorage.setItem(CACHE_KEY, JSON.stringify({ u, c: null })); } catch { /* */ } return; }
    const { data: c } = await supabase.from('couples').select('id,invite_code,kdf_salt,relationship_start_date').eq('id', profile.couple_id).single();
    const { data: partner } = await supabase.from('profiles').select('id,display_name').eq('couple_id', profile.couple_id).neq('id', userId).maybeSingle();
    let partnerMood: { emoji: string | null; label: string | null } | null = null;
    if (partner) {
      const { data: m } = await supabase.from('moods').select('emoji,label').eq('user_id', partner.id).maybeSingle();
      partnerMood = m ?? null;
    }
    const coupleData = {
      id: profile.couple_id, inviteCode: c?.invite_code, kdfSalt: c?.kdf_salt,
      relationshipStartDate: c?.relationship_start_date,
      partner: partner ? { ...partner, ...partnerMood } : null,
    };
    setCouple(coupleData);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ u, c: coupleData })); } catch { /* */ }
  }

  async function refreshMe() {
    // Показываем кеш мгновенно, если есть
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached.u) setUser(cached.u);
        if (cached.c) setCouple(cached.c);
        setLoading(false);
      }
    } catch { /* */ }

    // Проверяем сессию локально (без сетевого запроса)
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await loadProfileAndCouple(session.user.id);
    } else {
      setUser(null); setCouple(null);
      try { localStorage.removeItem(CACHE_KEY); } catch { /* */ }
    }
    setLoading(false);
  }

  useEffect(() => {
    void refreshMe();
    // Fallback: если за 8 секунд не загрузилось — показываем UI всё равно
    const t = setTimeout(() => { setLoading(false); try { localStorage.removeItem(CACHE_KEY); } catch {} }, 8000);
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session?.user) void loadProfileAndCouple(session.user.id);
      else { setUser(null); setCouple(null); setCoupleKey(null); }
    });
    return () => { clearTimeout(t); sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Вход по логину ИЛИ email. Если ввели не email — резолвим email по логину (RPC).
  async function login(loginOrEmail: string, password: string, remember = true) {
    // ВАЖНО: флаг ставим ДО входа — токен сразу пишется в нужное хранилище
    // (localStorage при «запомнить», иначе sessionStorage — очищается при выходе).
    setRemember(remember);
    let email = loginOrEmail.trim();
    if (!email.includes('@')) {
      const { data } = await supabase.rpc('email_for_login', { p_login: email.toLowerCase() });
      if (!data) throw new Error('Логин не найден');
      email = data;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    await refreshMe();
  }

  // Регистрация: только создаём аккаунт. Пара настраивается ОТДЕЛЬНО после входа
  // (так корректно работает с включённым подтверждением email).
  async function register(email: string, password: string, username: string, birthDate: string, inviteCode: string, consentIp: string) {
    // Серверная проверка логина (длина/уникальность/обязательный инвайт) ДО создания аккаунта.
    const { error: chk } = await supabase.rpc('check_username', { p_username: username, p_invite: inviteCode });
    if (chk) throw new Error(chk.message);
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { data: { display_name: username, username, birth_date: birthDate, invite: inviteCode, consent_ip: consentIp } },
    });
    if (error) {
      if (error.message.includes('already') || error.message.includes('registered') || error.message.includes('exists'))
        throw new Error('Эта почта уже используется. Войдите или используйте другую.');
      throw new Error(error.message);
    }
    if (data.session) { await refreshMe(); return { needsConfirm: false }; }
    return { needsConfirm: true }; // нужно подтвердить почту и войти
  }

  async function createCouple() {
    const salt = b64encode(crypto.getRandomValues(new Uint8Array(16)));
    const { error } = await supabase.rpc('create_couple', { p_salt: salt });
    if (error) throw new Error(error.message);
    await refreshMe();
  }

  async function joinCouple(inviteCode: string) {
    const { error } = await supabase.rpc('join_couple', { p_invite: inviteCode });
    if (error) throw new Error(error.message);
    await refreshMe();
  }

  async function unlock(passphrase: string) {
    if (!couple?.kdfSalt) throw new Error('нет соли пары');
    setCoupleKey(await deriveCoupleKey(passphrase, couple.kdfSalt));
  }

  async function logout() {
    await supabase.auth.signOut();
    setUser(null); setCouple(null); setCoupleKey(null);
    try { localStorage.removeItem(CACHE_KEY); } catch { /* */ }
  }

  return (
    <Ctx.Provider value={{ user, couple, coupleKey, loading, login, register, createCouple, joinCouple, unlock, refreshMe, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used within SessionProvider');
  return v;
}
