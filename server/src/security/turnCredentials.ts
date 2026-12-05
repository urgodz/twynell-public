import crypto from 'node:crypto';
import { config } from '../config.js';

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface TurnConfig {
  iceServers: IceServer[];
  // 'relay' — весь трафик через TURN, IP скрыт (по умолчанию).
  // 'all'   — разрешает прямые кандидаты (раскрывает IP); только при allow_direct.
  iceTransportPolicy: 'relay' | 'all';
}

/**
 * Эфемерные TURN-креды по схеме coturn `use-auth-secret` (REST API):
 *   username   = "<unix_expiry>:<userId>"
 *   credential = base64( HMAC-SHA1( static_auth_secret, username ) )
 *
 * Режимы:
 *  - allowDirect=false (по умолчанию): ТОЛЬКО TURN + policy 'relay'. Браузер не
 *    определяет свой IP и весь медиа-трафик идёт через ретранслятор → реальный
 *    IP хоста гостям не виден (гости видят адрес TURN-сервера).
 *  - allowDirect=true: добавляем STUN и policy 'all' → возможно прямое P2P
 *    (оффлоад с сервера), но IP участников становится виден. Включается только
 *    по явному согласию (флаг комнаты allow_direct).
 */
export function generateTurnConfig(userId: string, allowDirect = false): TurnConfig {
  const expiry = Math.floor(Date.now() / 1000) + config.TURN_CRED_TTL;
  const username = `${expiry}:${userId}`;
  const credential = crypto
    .createHmac('sha1', config.TURN_STATIC_AUTH_SECRET)
    .update(username)
    .digest('base64');

  const turn: IceServer = {
    urls: [
      `turn:${config.TURN_PUBLIC_IP}:${config.TURN_PORT}?transport=udp`,
      `turn:${config.TURN_PUBLIC_IP}:${config.TURN_PORT}?transport=tcp`,
      `turns:${config.TURN_PUBLIC_IP}:${config.TURN_TLS_PORT}?transport=tcp`,
    ],
    username,
    credential,
  };

  if (allowDirect && config.STUN_URL) {
    return {
      iceServers: [{ urls: [config.STUN_URL] }, turn],
      iceTransportPolicy: 'all',
    };
  }
  return { iceServers: [turn], iceTransportPolicy: 'relay' };
}
