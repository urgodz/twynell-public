import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';

/**
 * Глобальный приёмник «нежностей» — работает на ЛЮБОЙ вкладке.
 * Если приложение свёрнуто/не в фокусе — показывает системное уведомление
 * (Windows/мобильный браузер), иначе — анимацию на весь экран.
 */
export default function PingListener() {
  const { couple, user } = useSession();
  const [overlay, setOverlay] = useState<string | null>(null);
  const chanRef = useRef<any>(null);

  useEffect(() => {
    if (!couple) return;
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
    const ch = supabase.channel(`couple-${couple.id}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'poke' }, ({ payload }: any) => {
      if (!payload || payload.from === user?.id) return;          // не реагируем на свой пинг
      setOverlay(payload.emoji);
      setTimeout(() => setOverlay(null), 2200);
      if (document.hidden || !document.hasFocus()) notify(payload.emoji);
    }).subscribe();
    chanRef.current = ch;
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couple?.id, user?.id]);

  function notify(emoji: string) {
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Twynell 💞', { body: `Партнёр шлёт вам ${emoji}`, tag: 'poke' });
      }
    } catch { /* ignore */ }
  }

  if (!overlay) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center pointer-events-none">
      <div className="text-[150px] animate-heartbeat drop-shadow-2xl">{overlay}</div>
    </div>
  );
}
