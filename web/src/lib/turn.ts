export interface IceConfig {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
}

/**
 * ICE-конфиг для P2P-соединений.
 *
 * Эфемерные TURN-креды берём с сервера (/api/stream/turn-credentials):
 * они живут ограниченное время (TTL) и НЕ лежат в публичном бандле —
 * это согласовано с CoTURN (use-auth-secret) в вашей конфигурации.
 *
 * Прод: relay через наш TURN (iceTransportPolicy:'relay' — реальные IP скрыты).
 * Фоллбэк (если креды недоступны): публичный STUN, прямой P2P.
 */
export async function getIceConfig(): Promise<IceConfig> {
  try {
    const res = await fetch('/api/stream/turn-credentials', { cache: 'no-store' });
    if (res.ok) {
      const c = (await res.json()) as { urls: string | string[]; username: string; credential: string };
      if (c.username && c.credential && c.urls) {
        return {
          iceServers: [{ urls: c.urls, username: c.username, credential: c.credential }],
          iceTransportPolicy: 'relay',
        };
      }
    }
  } catch {
    /* сеть/сервер недоступны — падаем на STUN ниже */
  }

  return {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    iceTransportPolicy: 'all',
  };
}
