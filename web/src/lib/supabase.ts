import { createClient } from '@supabase/supabase-js';

/**
 * Клиент Supabase. Используем ТОЛЬКО publishable (anon) ключ — он безопасен для
 * встраивания в приложение. Доступ к данным ограничивает Row Level Security в БД
 * (см. supabase/schema.sql), а НЕ секретность ключа.
 *
 * Значения берём из окружения сборки (web/.env): VITE_SUPABASE_URL,
 * VITE_SUPABASE_ANON_KEY. Secret key в клиент НЕ кладём никогда.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.warn('Supabase не сконфигурирован: задайте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в web/.env');
}

// «Запомнить меня». ВКЛ → токен сессии в localStorage (переживает перезапуск
// приложения и закрытие вкладки). ВЫКЛ → в sessionStorage, который очищается при
// полном закрытии приложения/вкладки, поэтому при следующем запуске пользователь
// не залогинен. Старый трюк через beforeunload в desktop-приложении НЕ срабатывал
// (закрытие окна = сворачивание в трей, событие unload не наступает).
const REMEMBER_KEY = 'twynell.remember';
function rememberOn(): boolean {
  try { return localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return true; }
}
export function setRemember(on: boolean): void {
  try { localStorage.setItem(REMEMBER_KEY, on ? '1' : '0'); } catch { /* */ }
}

// Читаем токен из обоих хранилищ (чтобы не разлогинивать уже вошедших при
// обновлении), а пишем в выбранное в зависимости от «запомнить меня».
const rememberAwareStorage = {
  getItem(key: string): string | null {
    try { return localStorage.getItem(key) ?? sessionStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string): void {
    try {
      if (rememberOn()) { localStorage.setItem(key, value); sessionStorage.removeItem(key); }
      else { sessionStorage.setItem(key, value); localStorage.removeItem(key); }
    } catch { /* */ }
  },
  removeItem(key: string): void {
    try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch { /* */ }
  },
};

export const supabase = createClient(url ?? '', anonKey ?? '', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: rememberAwareStorage,
  },
});
