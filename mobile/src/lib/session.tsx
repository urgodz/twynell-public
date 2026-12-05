import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, tokens } from './api';
import { deriveCoupleKey } from './crypto';

export interface Couple { id: string; inviteCode?: string; kdfSalt?: string; relationshipStartDate?: string | null; partner?: any; }
export interface User { id: string; email: string; displayName: string; }

interface Value {
  user: User | null; couple: Couple | null; coupleKey: CryptoKey | null; loading: boolean;
  login: (e: string, p: string) => Promise<void>;
  register: (e: string, p: string, n: string, invite?: string) => Promise<{ inviteCode?: string }>;
  unlock: (phrase: string) => Promise<void>;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<Value | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [couple, setCouple] = useState<Couple | null>(null);
  const [coupleKey, setCoupleKey] = useState<CryptoKey | null>(null);
  const [loading, setLoading] = useState(true);

  async function refreshMe() {
    if (!tokens.access) { setLoading(false); return; }
    try {
      const me = await api<{ user: User; couple: Couple | null }>('/api/auth/me');
      setUser(me.user); setCouple(me.couple);
    } catch { await tokens.clear(); }
    finally { setLoading(false); }
  }

  useEffect(() => { (async () => { await tokens.load(); await refreshMe(); })(); }, []);

  async function login(email: string, password: string) {
    const r = await api<any>('/api/auth/login', { method: 'POST', auth: false, body: JSON.stringify({ email, password }) });
    await tokens.set(r.accessToken, r.refreshToken); await refreshMe();
  }
  async function register(email: string, password: string, displayName: string, inviteCode?: string) {
    const r = await api<any>('/api/auth/register', { method: 'POST', auth: false, body: JSON.stringify({ email, password, displayName, inviteCode }) });
    await tokens.set(r.accessToken, r.refreshToken); await refreshMe();
    return { inviteCode: r.coupleInviteCode };
  }
  async function unlock(phrase: string) {
    if (!couple?.kdfSalt) throw new Error('no salt');
    setCoupleKey(await deriveCoupleKey(phrase, couple.kdfSalt));
  }
  async function logout() {
    api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    await tokens.clear(); setUser(null); setCouple(null); setCoupleKey(null);
  }

  return <Ctx.Provider value={{ user, couple, coupleKey, loading, login, register, unlock, refreshMe, logout }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside provider');
  return v;
}
