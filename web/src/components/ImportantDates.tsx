import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { listDates, addDate, removeDate, type CoupleDate } from '../lib/data';

function daysUntil(dateStr: string, recurring: boolean): number {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  if (recurring) {
    d.setFullYear(now.getFullYear());
    if (d < now) d.setFullYear(now.getFullYear() + 1);
  }
  return Math.round((d.getTime() - now.getTime()) / 86_400_000);
}

export default function ImportantDates() {
  const { couple } = useSession();
  const [items, setItems] = useState<CoupleDate[]>([]);
  const [title, setTitle] = useState(''); const [date, setDate] = useState(''); const [rec, setRec] = useState(true);

  const load = useCallback(async () => { if (couple) setItems(await listDates(couple.id)); }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!couple || !title.trim() || !date) return;
    await addDate(couple.id, title.trim(), date, rec); setTitle(''); setDate(''); await load();
  }

  const sorted = [...items].sort((a, b) => daysUntil(a.the_date, a.recurring) - daysUntil(b.the_date, b.recurring));

  return (
    <div className="card flex flex-col gap-2">
      <div className="font-display text-rose">📅 Важные даты</div>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input className="input flex-1 min-w-[120px]" placeholder="Событие (День знакомства…)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="input max-w-[150px]" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="text-blush/70 text-xs flex items-center gap-1"><input type="checkbox" checked={rec} onChange={(e) => setRec(e.target.checked)} />ежегодно</label>
        <button className="btn">+</button>
      </form>
      {sorted.map((d) => {
        const n = daysUntil(d.the_date, d.recurring);
        return (
          <div key={d.id} className="flex items-center gap-2 text-sm">
            <span className="flex-1">{d.title}<span className="text-blush/50"> — {n === 0 ? '🎉 сегодня' : `через ${n} дн.`}</span></span>
            <button onClick={() => removeDate(d.id).then(load)} className="text-rose text-xs">✕</button>
          </div>
        );
      })}
    </div>
  );
}
