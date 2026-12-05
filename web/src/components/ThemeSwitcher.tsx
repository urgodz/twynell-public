import { useState } from 'react';
import { THEMES, useTheme } from '../lib/theme';

/** Компактный переключатель тем (палитра-точки + выпадающий список). */
export default function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const current = THEMES.find((t) => t.id === theme)!;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 btn-ghost text-sm"
        title="Сменить тему"
      >
        <span className="inline-block w-3 h-3 rounded-full" style={{ background: current.swatch }} />
        🎨
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 z-20 card p-2 w-52 animate-pop">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => { setTheme(t.id); setOpen(false); }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-sm ${
                  t.id === theme ? 'bg-rose/20' : 'hover:bg-lilac/10'
                }`}
              >
                <span className="inline-block w-4 h-4 rounded-full ring-1 ring-white/20" style={{ background: t.swatch }} />
                {t.name}
                {t.id === theme && <span className="ml-auto text-rose">✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
