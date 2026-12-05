import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Skin = 'romantic' | 'minimal';

export interface Settings {
  skin: Skin;          // визуальный «скин» интерфейса (разный GUI)
  hearts: boolean;     // анимированный фон-сердечки
  reduceMotion: boolean; // меньше анимаций (плавность/перформанс)
  compact: boolean;    // плотный режим (меньше отступов)
  showWatch: boolean;  // вкладка «Просмотр»
  showFriends: boolean; // вкладка «Друзья»
  showCouple: boolean; // вкладка «Пара»
  soundVolume: number; // громкость звука уведомлений (0..1; 0 = выкл)
}

export const DEFAULTS: Settings = {
  skin: 'romantic', hearts: true, reduceMotion: false, compact: false,
  showWatch: true, showFriends: true, showCouple: true, soundVolume: 0.3,
};

const KEY = 'twynell.settings';

interface SettingsValue { settings: Settings; update: (patch: Partial<Settings>) => void; reset: () => void; }
const Ctx = createContext<SettingsValue | null>(null);

function apply(s: Settings) {
  const root = document.documentElement;
  root.classList.toggle('reduce-motion', s.reduceMotion);
  root.classList.toggle('compact', s.compact);
}

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* */ }
  return DEFAULTS;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(read);

  useEffect(() => { apply(settings); try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* */ } }, [settings]);

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  const reset = () => setSettings(DEFAULTS);

  return <Ctx.Provider value={{ settings, update, reset }}>{children}</Ctx.Provider>;
}

export function useSettings(): SettingsValue {
  const v = useContext(Ctx);
  if (!v) return { settings: DEFAULTS, update: () => {}, reset: () => {} };
  return v;
}
