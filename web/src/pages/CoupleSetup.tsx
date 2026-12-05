import { useState } from 'react';
import { useSession } from '../lib/session';
import { LogoMark } from '../components/Logo';
import AvatarEditor from '../components/AvatarEditor';

/**
 * Шаг после входа, если у пользователя ещё нет пары. Создаём новое пространство
 * пары (получаем код-приглашение для партнёра) или вступаем по коду.
 */
export default function CoupleSetup() {
  const { createCouple, joinCouple, couple, logout } = useSession();
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create() {
    setBusy(true); setError('');
    try { await createCouple(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function join() {
    setBusy(true); setError('');
    try { await joinCouple(invite.trim()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen grid place-items-center p-4 relative z-10">
      <div className="card w-full max-w-md flex flex-col gap-4 animate-pop">
        <div className="flex flex-col items-center gap-2">
          <LogoMark size={48} />
          <h1 className="font-display text-2xl text-rose">Ваше пространство пары</h1>
          <AvatarEditor />
          <span className="text-blush/50 text-xs">Нажмите на кружок, чтобы поставить аватар</span>
        </div>

        {couple?.inviteCode && (
          <div className="bg-night rounded-xl p-3 text-center">
            <div className="text-blush/70 text-sm">Код-приглашение для партнёра:</div>
            <div className="text-2xl font-mono text-lilac select-all">{couple.inviteCode}</div>
          </div>
        )}

        <button className="btn" disabled={busy} onClick={create}>Создать новое пространство</button>

        <div className="flex items-center gap-2 text-blush/40 text-xs"><div className="flex-1 h-px bg-lilac/20" />или<div className="flex-1 h-px bg-lilac/20" /></div>

        <div className="flex gap-2">
          <input className="input" placeholder="Код приглашения партнёра" value={invite}
            onChange={(e) => setInvite(e.target.value)} />
          <button className="btn-ghost" disabled={busy || !invite.trim()} onClick={join}>Войти в пару</button>
        </div>

        {error && <div className="text-rose text-sm">{error}</div>}
        <button onClick={logout} className="text-blush/50 text-xs hover:text-rose">Выйти</button>
      </div>
    </div>
  );
}
