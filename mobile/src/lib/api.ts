import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '../config';

const ACCESS_KEY = '2date.access';
const REFRESH_KEY = '2date.refresh';

let accessToken: string | null = null;
let refreshToken: string | null = null;

export const tokens = {
  get access() { return accessToken; },
  get refresh() { return refreshToken; },
  async load() {
    accessToken = await AsyncStorage.getItem(ACCESS_KEY);
    refreshToken = await AsyncStorage.getItem(REFRESH_KEY);
  },
  async set(access: string, refresh?: string) {
    accessToken = access;
    await AsyncStorage.setItem(ACCESS_KEY, access);
    if (refresh) { refreshToken = refresh; await AsyncStorage.setItem(REFRESH_KEY, refresh); }
  },
  async clear() {
    accessToken = null; refreshToken = null;
    await AsyncStorage.multiRemove([ACCESS_KEY, REFRESH_KEY]);
  },
};

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  const res = await fetch(`${API_BASE}/api/auth/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) { await tokens.clear(); return false; }
  const data = await res.json();
  await tokens.set(data.accessToken, data.refreshToken);
  return true;
}

export async function api<T = unknown>(path: string, opts: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const { auth = true, headers, ...rest } = opts;
  const doFetch = () => {
    const h: Record<string, string> = { ...(headers as Record<string, string>) };
    if (rest.body && !(rest.body instanceof FormData) && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (auth && accessToken) h['Authorization'] = `Bearer ${accessToken}`;
    return fetch(`${API_BASE}${path}`, { ...rest, headers: h });
  };
  let res = await doFetch();
  if (res.status === 401 && auth && (await tryRefresh())) res = await doFetch();
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text().catch(() => '')}`);
  const ct = res.headers.get('Content-Type') ?? '';
  return (ct.includes('application/json') ? res.json() : res.arrayBuffer()) as Promise<T>;
}
