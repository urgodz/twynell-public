import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { listBucket, addBucket, toggleBucket, removeBucket, type BucketItem } from '../lib/data';

export default function BucketList() {
  const { couple } = useSession();
  const [items, setItems] = useState<BucketItem[]>([]);
  const [text, setText] = useState('');

  const load = useCallback(async () => { if (couple) setItems(await listBucket(couple.id)); }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!couple || !text.trim()) return;
    await addBucket(couple.id, text.trim()); setText(''); await load();
  }

  const doneCount = items.filter((i) => i.done).length;

  return (
    <div className="card flex flex-col gap-2">
      <div className="font-display text-rose">🌍 Совместный бакет-лист <span className="text-blush/50 text-sm">({doneCount}/{items.length})</span></div>
      <form onSubmit={add} className="flex gap-2">
        <input className="input" placeholder="Что хотим сделать вместе? (прыгнуть с парашютом…)" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn">+</button>
      </form>
      {items.map((b) => (
        <div key={b.id} className={`flex items-center gap-2 text-sm ${b.done ? 'opacity-60' : ''}`}>
          <button onClick={() => toggleBucket(b.id, !b.done).then(load)}>{b.done ? '✅' : '⬜'}</button>
          <span className={`flex-1 ${b.done ? 'line-through' : ''}`}>{b.text}</span>
          <button onClick={() => removeBucket(b.id).then(load)} className="text-rose text-xs">✕</button>
        </div>
      ))}
    </div>
  );
}
