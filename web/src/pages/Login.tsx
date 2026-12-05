import { useState } from 'react';
import { useSession } from '../lib/session';
import { LogoMark } from '../components/Logo';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ConsentModal from '../components/ConsentModal';

async function fetchIp(): Promise<string> {
  try {
    const r = await fetch('https://api.ipify.org?format=json');
    const j = await r.json();
    return j.ip ?? '';
  } catch { return ''; }
}

export default function Login() {
  const { login, register } = useSession();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginField, setLoginField] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [remember, setRemember] = useState(true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setInfo('');
    if (mode === 'login') {
      setBusy(true);
      try { await login(loginField, password, remember); }
      catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
      return;
    }
    // Регистрация: валидируем и показываем экран согласий (инвайт обязателен).
    if (username.trim().length < 4) { setError('Логин минимум 4 символа'); return; }
    if (!birthDate) { setError('Укажите дату рождения'); return; }
    if (!invite.trim()) { setError('Регистрация только по инвайт-коду'); return; }
    setShowConsent(true);
  }

  // Пользователь согласился → берём IP и регистрируем.
  async function doRegister() {
    setBusy(true); setError('');
    try {
      const ip = await fetchIp();
      const res = await register(email, password, username.trim(), birthDate, invite.trim(), ip);
      setShowConsent(false);
      if (res.needsConfirm) {
        setInfo('Мы отправили письмо для подтверждения. Подтвердите почту и войдите по своему логину.');
        setMode('login');
      }
    } catch (err) { setError((err as Error).message); setShowConsent(false); }
    finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen grid place-items-center p-4 relative z-10">
      <div className="absolute top-4 right-4"><ThemeSwitcher /></div>
      <form onSubmit={submit} className="card w-full max-w-sm flex flex-col gap-3 animate-pop">
        <div className="flex flex-col items-center gap-2">
          <div className="animate-heartbeat"><LogoMark size={64} /></div>
          <h1 className="font-display text-3xl"><span className="text-rose">Twy</span><span className="text-blush">nell</span></h1>
        </div>
        <p className="text-center text-blush/70 text-sm">
          {mode === 'login' ? 'Вход для пары 💞' : 'Регистрация по приглашению'}
        </p>

        {mode === 'register' && (
          <>
            <input className="input" placeholder="Логин (мин. 4 симв., латиница/цифры)" value={username}
              onChange={(e) => setUsername(e.target.value)} required autoCapitalize="none" />
            <label className="text-blush/60 text-xs -mb-2">Дата рождения</label>
            <input className="input" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
            <input className="input" placeholder="Инвайт-код (обязательно)" value={invite}
              onChange={(e) => setInvite(e.target.value)} required autoCapitalize="none" />
          </>
        )}
        {mode === 'login' ? (
          <input className="input" placeholder="Логин или email" value={loginField}
            onChange={(e) => setLoginField(e.target.value)} required autoCapitalize="none" />
        ) : (
          <input className="input" type="email" placeholder="Email" value={email}
            onChange={(e) => setEmail(e.target.value)} required />
        )}
        <input className="input" type="password" placeholder="Пароль (мин. 10 символов)" value={password}
          onChange={(e) => setPassword(e.target.value)} required minLength={10} />

        {error && <div className="text-rose text-sm">{error}</div>}
        {info && <div className="bg-night rounded-xl p-3 text-sm text-blush">{info}</div>}

        {mode === 'login' && (
          <label className="flex items-center gap-2 text-blush/60 text-sm cursor-pointer">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Запомнить меня
          </label>
        )}

        <button className="btn" disabled={busy}>{mode === 'login' ? 'Войти' : 'Зарегистрироваться'}</button>
        <button type="button" className="text-blush/70 text-sm hover:text-rose"
          onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setInfo(''); }}>
          {mode === 'login' ? 'Есть инвайт? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
        </button>
      </form>

      {showConsent && <ConsentModal busy={busy} onAccept={doRegister} onCancel={() => setShowConsent(false)} />}
    </div>
  );
}
