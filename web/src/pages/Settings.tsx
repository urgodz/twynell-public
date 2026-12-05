import { useState } from 'react';
import { useSettings, type Skin } from '../lib/settings';
import { useTheme, THEMES } from '../lib/theme';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-center gap-3 py-2 cursor-pointer">
      <button type="button" onClick={() => onChange(!on)}
        className={`w-11 h-6 rounded-full shrink-0 transition relative ${on ? 'bg-rose' : 'bg-night ring-1 ring-lilac/30'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </button>
      <span className="flex-1 min-w-0">
        <span className="text-blush block">{label}</span>
        {hint && <span className="text-blush/40 text-xs block">{hint}</span>}
      </span>
    </label>
  );
}

const SKINS: { id: Skin; name: string; desc: string }[] = [
  { id: 'romantic', name: '💞 Романтик', desc: 'Стекло, скругления, сердечки, градиенты — текущий дизайн.' },
  { id: 'minimal', name: '◻️ Минимал', desc: 'Плоский, строгий, без стекла и анимаций фона. Чёткие формы.' },
];

export default function Settings() {
  const { settings, update, reset } = useSettings();
  const { theme, setTheme } = useTheme();
  const { logout } = useSession();
  const [busy, setBusy] = useState('');

  async function signOutEverywhere() {
    if (!confirm('Выйти на всех устройствах? Все сессии будут завершены.')) return;
    setBusy('signout');
    try { await supabase.auth.signOut({ scope: 'global' }); } catch { /* */ }
    await logout();
  }

  function clearLocal() {
    if (!confirm('Очистить локальные данные (кэш профиля, секретный ключ чата)? Настройки сохранятся.')) return;
    try {
      localStorage.removeItem('twynell_profile');
      localStorage.removeItem('twynell.access');
      localStorage.removeItem('twynell.refresh');
    } catch { /* */ }
    location.reload();
  }

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-4">
      <div className="font-display text-rose text-2xl">⚙ Настройки</div>

      {/* Внешний вид */}
      <div className="card flex flex-col gap-3">
        <div className="text-blush/80 font-semibold">Внешний вид</div>

        <div className="text-blush/60 text-sm">Скин интерфейса</div>
        <div className="grid sm:grid-cols-2 gap-2">
          {SKINS.map((s) => (
            <button key={s.id} onClick={() => update({ skin: s.id })}
              className={`text-left p-3 rounded-xl border transition ${settings.skin === s.id ? 'border-rose bg-rose/10' : 'border-lilac/20 hover:border-lilac/40'}`}>
              <div className="font-semibold text-blush">{s.name} {settings.skin === s.id && <span className="text-rose">✓</span>}</div>
              <div className="text-blush/50 text-xs mt-1">{s.desc}</div>
            </button>
          ))}
        </div>

        <div className="text-blush/60 text-sm mt-2">Цветовая тема</div>
        <div className="flex flex-wrap gap-2">
          {THEMES.map((t) => (
            <button key={t.id} onClick={() => setTheme(t.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm border transition ${theme === t.id ? 'border-rose bg-rose/10' : 'border-lilac/20 hover:border-lilac/40'}`}>
              <span className="inline-block w-4 h-4 rounded-full ring-1 ring-white/20" style={{ background: t.swatch }} />
              {t.name}{theme === t.id && <span className="text-rose">✓</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Функции */}
      <div className="card flex flex-col">
        <div className="text-blush/80 font-semibold mb-1">Функции и анимации</div>
        <Toggle on={settings.hearts} onChange={(v) => update({ hearts: v })} label="Анимированный фон (сердечки)" hint="Отключите для строгого вида и экономии ресурсов." />
        <Toggle on={settings.reduceMotion} onChange={(v) => update({ reduceMotion: v })} label="Меньше анимаций" hint="Отключает переходы и эффекты — плавнее на слабых устройствах." />
        <Toggle on={settings.compact} onChange={(v) => update({ compact: v })} label="Плотный режим" hint="Меньше отступов, больше контента на экране." />
        <div className="border-t border-lilac/10 my-1" />
        <Toggle on={settings.showWatch} onChange={(v) => update({ showWatch: v })} label="Вкладка «Просмотр»" />
        <Toggle on={settings.showFriends} onChange={(v) => update({ showFriends: v })} label="Вкладка «Друзья»" />
        <Toggle on={settings.showCouple} onChange={(v) => update({ showCouple: v })} label="Вкладка «Пара»" />
        <div className="border-t border-lilac/10 my-1" />
        <label className="flex items-center gap-3 py-2">
          <span className="text-lg w-7 text-center shrink-0">{settings.soundVolume > 0 ? '🔊' : '🔇'}</span>
          <span className="flex-1 min-w-0">
            <span className="text-blush block">Звук уведомлений</span>
            <span className="text-blush/40 text-xs block">Громкость сигнала при новых сообщениях.</span>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={settings.soundVolume}
            onChange={(e) => update({ soundVolume: +e.target.value })} className="w-28 shrink-0" />
        </label>
      </div>

      {/* Безопасность */}
      <div className="card flex flex-col gap-2">
        <div className="text-blush/80 font-semibold">Безопасность</div>
        <p className="text-blush/50 text-sm">Если вы заходили с чужого устройства — завершите все сессии.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost text-sm text-rose border-rose/30" disabled={busy === 'signout'} onClick={signOutEverywhere}>
            {busy === 'signout' ? '…' : 'Выйти на всех устройствах'}
          </button>
          <button className="btn-ghost text-sm" onClick={clearLocal}>Очистить локальные данные</button>
        </div>
      </div>

      <button className="btn-ghost text-sm self-start text-blush/50" onClick={reset}>Сбросить настройки к стандартным</button>
    </div>
  );
}
