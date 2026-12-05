import type { WebSocket } from 'ws';

export const MAX_PEERS_PER_ROOM = 5;

export interface Peer {
  peerId: string;
  userId: string;
  displayName: string;
  ws: WebSocket;
  isHost: boolean;
}

/**
 * Живая P2P-комната (mesh). Идентифицируется по ownerId (одна комната на хоста).
 * Сервер НЕ ретранслирует медиа — он лишь сигналинг (offer/answer/ICE) между
 * одобренными участниками. Медиа идёт напрямую/через TURN (см. iceConfig).
 *
 * Три рубежа доступа реализованы в signaling.ts:
 *   1) дружба с хостом, 2) код комнаты, 3) ручное подтверждение хоста.
 * Здесь — только состояние: одобренные участники и ожидающие подтверждения.
 */
export class Room {
  readonly ownerId: string;
  readonly allowDirect: boolean;
  readonly members = new Map<string, Peer>(); // одобренные (включая хоста)
  readonly pending = new Map<string, Peer>(); // ждут подтверждения хоста

  constructor(ownerId: string, allowDirect: boolean) {
    this.ownerId = ownerId;
    this.allowDirect = allowDirect;
  }

  isFull(): boolean {
    return this.members.size >= MAX_PEERS_PER_ROOM;
  }

  host(): Peer | undefined {
    for (const p of this.members.values()) if (p.isHost) return p;
    return undefined;
  }

  isMember(peerId: string): boolean {
    return this.members.has(peerId);
  }

  /** Рассылка события одобренным участникам (опц. кроме одного). */
  broadcast(event: string, data: unknown, exceptPeerId?: string): void {
    const payload = JSON.stringify({ event, data });
    for (const p of this.members.values()) {
      if (p.peerId === exceptPeerId) continue;
      if (p.ws.readyState === p.ws.OPEN) p.ws.send(payload);
    }
  }

  sendTo(peerId: string, event: string, data: unknown): void {
    const p = this.members.get(peerId) ?? this.pending.get(peerId);
    if (p && p.ws.readyState === p.ws.OPEN) p.ws.send(JSON.stringify({ event, data }));
  }

  isEmpty(): boolean {
    return this.members.size === 0 && this.pending.size === 0;
  }
}
