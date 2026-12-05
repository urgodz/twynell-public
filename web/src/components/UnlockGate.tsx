import { useState, type ReactNode } from 'react';
import { useSession } from '../lib/session';

/**
 * Гейт E2EE: пока не введена общая кодовая фраза пары, контент (альбом/чат)
 * не показывается, т.к. без coupleKey его невозможно расшифровать.
 * Кодовая фраза НИКОГДА не уходит на сервер — из неё локально выводится ключ.
 */
export default function UnlockGate({ children }: { children: ReactNode }) {
  const { coupleKey, couple, unlock } = useSession();
  const [phrase, setPhrase] = useState('');
  const [error, setError] = useState('');

  if (!couple) return <div className="card">Сначала создайте пару или присоединитесь по коду.</div>;
  if (coupleKey) return <>{children}</>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try { await unlock(phrase); } catch { setError('Не удалось вывести ключ'); }
  }

  return (
    <form onSubmit={submit} className="card max-w-sm mx-auto flex flex-col gap-3">
      <div className="text-blush">🔐 Введите общую кодовую фразу пары</div>
      <p className="text-sm text-blush/60">
        Оба партнёра вводят одинаковую секретную фразу. Из неё на устройстве выводится
        ключ шифрования. Сервер фразу не знает и прочитать ваши фото/сообщения не может.
      </p>
      <input className="input" type="password" placeholder="Секретная фраза пары"
        value={phrase} onChange={(e) => setPhrase(e.target.value)} required />
      {error && <div className="text-rose text-sm">{error}</div>}
      <button className="btn">Разблокировать</button>
    </form>
  );
}
