import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export const THEMES = [
  { id: 'midnight', name: 'Полуночный роман', swatch: '#ff6b9d' },
  { id: 'sunset', name: 'Закат', swatch: '#ff7a5f' },
  { id: 'ocean', name: 'Океан', swatch: '#5fd1c5' },
  { id: 'wine', name: 'Вино', swatch: '#e95a7a' },
  { id: 'lavender', name: 'Лаванда', swatch: '#c678ff' },
  // Нейтральные (не «розовые») темы
  { id: 'mono', name: 'Чёрно-белая', swatch: '#c8c8cf' },
  { id: 'indigo', name: 'Индиго', swatch: '#6d8bff' },
  { id: 'forest', name: 'Лес', swatch: '#46c08a' },
  { id: 'ember', name: 'Уголь', swatch: '#ff9a52' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
const STORAGE_KEY = '2date.theme';

interface ThemeValue { theme: ThemeId; setTheme: (t: ThemeId) => void; }
const Ctx = createContext<ThemeValue | null>(null);

function applyTheme(t: ThemeId) {
  document.documentElement.dataset.theme = t;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeId | null;
    return saved && THEMES.some((t) => t.id === saved) ? saved : 'midnight';
  });

  useEffect(() => { applyTheme(theme); localStorage.setItem(STORAGE_KEY, theme); }, [theme]);

  return <Ctx.Provider value={{ theme, setTheme: setThemeState }}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside provider');
  return v;
}
