import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { listNotes, addNote, removeNote, type Note } from '../lib/data';

const COLORS = ['bg-rose/20', 'bg-lilac/20', 'bg-blush/20'];

export default function LoveNotes() {
  const { couple, user } = useSession();
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');

  const load = useCallback(async () => { if (couple) setNotes(await listNotes(couple.id)); }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!couple || !text.trim()) return;
    await addNote(couple.id, text.trim()); setText(''); await load();
  }

  return (
    <div className="card flex flex-col gap-2">
      <div className="font-display text-rose">💌 Записки</div>
      <form onSubmit={add} className="flex gap-2">
        <input className="input" placeholder="Оставь тёплые слова…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn">Прикрепить</button>
      </form>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {notes.map((n, i) => (
          <div key={n.id} className={`${COLORS[i % COLORS.length]} rounded-xl p-2 text-sm relative`}>
            <div className="break-words">{n.text}</div>
            <div className="text-blush/40 text-[10px] mt-1">{n.author_id === user?.id ? 'вы' : 'половинка'}</div>
            {n.author_id === user?.id && <button onClick={() => removeNote(n.id).then(load)} className="absolute top-1 right-1 text-rose text-xs">✕</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
