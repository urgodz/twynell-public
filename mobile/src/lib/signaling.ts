import { WS_BASE } from '../config';

type Handler = (data: any) => void;

/** WSS-сигналинг для RN (тот же протокол, что у веб-клиента). */
export class Signaling {
  private ws: WebSocket | null = null;
  private seq = 0;
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: any) => void }>();
  private listeners = new Map<string, Set<Handler>>();

  connect(token: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/?token=${encodeURIComponent(token)}`);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = (e) => reject(e);
      ws.onmessage = (ev) => this.onMessage(String(ev.data));
      ws.onclose = () => { for (const p of this.pending.values()) p.reject(new Error('closed')); this.pending.clear(); };
    });
  }
  private onMessage(raw: string) {
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id)!; this.pending.delete(m.id);
      m.ok ? p.resolve(m.data) : p.reject(new Error(String(m.error))); return;
    }
    if (m.event) this.listeners.get(m.event)?.forEach((h) => h(m.data));
  }
  request<T = any>(action: string, data: Record<string, unknown> = {}): Promise<T> {
    const id = String(++this.seq);
    return new Promise<T>((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return reject(new Error('not connected'));
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, action, data }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout')); } }, 15000);
    });
  }
  send(action: string, data: Record<string, unknown> = {}) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ action, data }));
  }
  on(event: string, h: Handler) { (this.listeners.get(event) ?? this.listeners.set(event, new Set()).get(event)!).add(h); }
  close() { this.ws?.close(); this.ws = null; }
}
