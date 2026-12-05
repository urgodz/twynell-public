import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { listMemories, addMemory, type Memory } from '../lib/data';

export default function MemoryJar() {
  const { couple } = useSession();
  const [items, setItems] = useState<Memory[]>([]);
  const [text, setText] = useState('');
  const [drawn, setDrawn] = useState<Memory | null>(null);

  const load = useCallback(async () => { if (couple) setItems(await listMemories(couple.id)); }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!couple || !text.trim()) return;
    await addMemory(couple.id, text.trim()); setText(''); await load();
  }
  function draw() { if (items.length) setDrawn(items[Math.floor(Math.random() * items.length)]!); }

  return (
    <div className="card flex flex-col gap-2">
      <div className="font-display text-rose">🫙 Банка воспоминаний</div>
      <form onSubmit={add} className="flex gap-2">
        <input className="input" placeholder="Запиши приятный момент…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn">В банку</button>
      </form>
      <div className="flex items-center gap-2">
        <button className="btn-ghost" onClick={draw} disabled={!items.length}>Достать случайное 🎲</button>
        <span className="text-blush/50 text-xs">{items.length} в банке</span>
      </div>
      {drawn && <div className="bg-night rounded-xl p-3 text-blush animate-pop">«{drawn.text}»</div>}
    </div>
  );
}
