import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';

type Phase = 'loading' | 'ok' | 'enroll' | 'challenge';

/**
 * 2FA-гейт для входа в админ-панель (TOTP, Google Authenticator).
 * Использует встроенный Supabase MFA — секрет хранит Supabase, не мы.
 * Пускает дальше только при уровне сессии aal2 (подтверждён 6-значный код).
 */
export default function TwoFactorGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [factorId, setFactorId] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const enrolling = useRef(false);

  const check = useCallback(async () => {
    setErr('');
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') { setPhase('ok'); return; }
    const { data: list } = await supabase.auth.mfa.listFactors();
    const verified = (list?.totp ?? []).filter((f) => f.status === 'verified');
    if (verified[0]) { setFactorId(verified[0].id); setPhase('challenge'); }
    else setPhase('enroll');
  }, []);
  useEffect(() => { void check(); }, [check]);

  // Старт привязки нового TOTP-фактора (QR + секрет).
  const startEnroll = useCallback(async () => {
    if (enrolling.current) return;
    enrolling.current = true;
    setBusy(true); setErr('');
    try {
      // Убираем недоведённые до конца факторы, чтобы enroll не конфликтовал.
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of (list?.all ?? [])) {
        if (f.factor_type === 'totp' && f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'panel-' + Date.now() });
      if (error || !data) { setErr(error?.message || 'Не удалось включить 2FA'); return; }
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
    } finally { setBusy(false); enrolling.current = false; }
  }, []);

  useEffect(() => { if (phase === 'enroll' && !qr) void startEnroll(); }, [phase, qr, startEnroll]);

  async function verify() {
    if (code.trim().length < 6 || busy) return;
    setBusy(true); setErr('');
    try {
      const { data: ch, error: e1 } = await supabase.auth.mfa.challenge({ factorId });
      if (e1 || !ch) { setErr(e1?.message || 'Ошибка'); return; }
      const { error: e2 } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code: code.trim() });
      if (e2) { setErr('Неверный код — попробуйте ещё раз'); return; }
      setCode(''); setQr(''); setSecret('');
      await check();
    } finally { setBusy(false); }
  }

  if (phase === 'loading') return <div className="card text-blush/60">Проверка двухфакторной защиты…</div>;
  if (phase === 'ok') return <>{children}</>;

  return (
    <div className="max-w-md mx-auto card flex flex-col gap-3">
      <div className="font-display text-rose text-xl">🔐 Двухфакторный вход в панель</div>

      {phase === 'enroll' ? (
        <>
          <p className="text-blush/60 text-sm">
            Отсканируйте QR-код в приложении <b>Google Authenticator</b> (или Authy / 1Password),
            затем введите 6-значный код для подтверждения.
          </p>
          {busy && !qr && <div className="text-blush/50 text-sm">Готовим QR…</div>}
          {qr && (
            <div className="flex flex-col items-center gap-2">
              <img src={qr} alt="QR" className="w-44 h-44 bg-white rounded-lg p-2" />
              <div className="text-blush/40 text-[11px] text-center break-all">
                Или вручную: <span className="font-mono text-lilac select-all">{secret}</span>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="text-blush/60 text-sm">Введите 6-значный код из приложения-аутентификатора.</p>
      )}

      <input className="input text-center tracking-[0.4em] text-lg" inputMode="numeric" maxLength={6}
        placeholder="000000" value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => { if (e.key === 'Enter') void verify(); }} autoFocus />
      {err && <div className="text-rose text-sm">{err}</div>}
      <button className="btn" disabled={busy || code.length < 6} onClick={verify}>
        {busy ? '…' : phase === 'enroll' ? 'Подтвердить и включить' : 'Войти'}
      </button>
    </div>
  );
}
