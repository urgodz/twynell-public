import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';

const PINGS: [string, string][] = [['🤗', 'Обнять'], ['💋', 'Поцеловать'], ['❤️', 'Люблю'], ['🥰', 'Скучаю']];

/** Кнопки отправки «нежностей». Приём/анимацию делает глобальный PingListener. */
export default function HugKiss() {
  const { couple, user } = useSession();
  const chanRef = useRef<any>(null);
  const [sent, setSent] = useState('');

  useEffect(() => {
    if (!couple) return;
    // тот же топик, что слушает партнёр; self:false — себе эхо не шлём
    const ch = supabase.channel(`couple-${couple.id}`, { config: { broadcast: { self: false } } });
    ch.subscribe();
    chanRef.current = ch;
    return () => { supabase.removeChannel(ch); };
  }, [couple?.id]);

  function send(emoji: string) {
    chanRef.current?.send({ type: 'broadcast', event: 'poke', payload: { emoji, from: user?.id } });
    setSent(emoji); setTimeout(() => setSent(''), 1500);
  }

  return (
    <div className="card">
      <div className="font-display text-rose mb-2">💞 Послать нежность</div>
      <div className="flex gap-2 flex-wrap">
        {PINGS.map(([e, label]) => <button key={e} className="btn-ghost" onClick={() => send(e)}>{e} {label}</button>)}
      </div>
      <div className="text-blush/40 text-xs mt-1">
        {sent ? `Отправлено ${sent}` : 'Партнёр получит уведомление, даже если приложение свёрнуто.'}
      </div>
    </div>
  );
}
