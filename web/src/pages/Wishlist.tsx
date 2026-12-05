import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { listWishes, addWish, toggleWish, removeWish, type WishItem, type WishExtra } from '../lib/data';

interface Preview { title: string | null; image: string | null; price: string | null }

async function fetchPreview(url: string): Promise<Preview | null> {
  // Desktop: use Electron bridge
  if (window.twynell?.linkPreview) {
    try {
      const p = await Promise.race([
        window.twynell.linkPreview(url),
        new Promise<null>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
      ]);
      return { title: p?.title ?? null, image: p?.image ?? null, price: p?.price ?? null };
    } catch { return null; }
  }
  // Web: use server endpoint (no auth needed)
  try {
    const res = await fetch(`/api/stream/link-preview?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return { title: data.title ?? null, image: data.image ?? null, price: data.price ?? null };
  } catch { return null; }
}

export default function Wishlist() {
  const { couple, user } = useSession();
  const [items, setItems] = useState<WishItem[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  const load = useCallback(async () => {
    if (couple) setItems(await listWishes(couple.id));
  }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  if (!couple) return <div className="card">Сначала создайте пару на «Главной».</div>;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const val = input.trim();
    if (!val || !couple) return;
    setBusy(true);
    setInput('');

    const isUrl = /^https?:\/\//i.test(val);
    const tempId = crypto.randomUUID();

    const optimistic: WishItem = {
      id: tempId, author_id: user!.id, text: val, done: false, created_at: new Date().toISOString(),
      url: isUrl ? val : null,
    };
    setItems((prev) => [optimistic, ...prev]);

    try {
      let extra: WishExtra = {};
      if (isUrl) {
        extra = { url: val };
        setPreviewing(true);
        const p = await fetchPreview(val);
        setPreviewing(false);
        if (p) {
          extra = { url: val, title: p.title ?? undefined, image_url: p.image ?? undefined, price: p.price ?? undefined };
          setItems((prev) => prev.map((x) => x.id === tempId ? { ...x, title: p.title || undefined, image_url: p.image || undefined, price: p.price || undefined } : x));
        }
        await addWish(couple.id, p?.title || val, extra);
      } else {
        await addWish(couple.id, val, {});
      }
    } catch {
      setItems((prev) => prev.filter((x) => x.id !== tempId));
      setInput(val);
    } finally {
      setBusy(false);
      setPreviewing(false);
      await load();
    }
  }

  async function toggle(w: WishItem) {
    setItems((prev) => prev.map((x) => x.id === w.id ? { ...x, done: !w.done } : x));
    await toggleWish(w.id, !w.done);
  }
  async function del(w: WishItem) {
    setItems((prev) => prev.filter((x) => x.id !== w.id));
    await removeWish(w.id);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card">
        <div className="font-display text-rose text-xl">🎁 Виш-лист пары</div>
        <p className="text-blush/60 text-sm mb-2">
          Вставь ссылку на товар (Amazon / AliExpress / Wildberries…) — подтянем фото и цену.
          Или просто напиши желание текстом.
        </p>
        <form onSubmit={add} className="flex gap-2">
          <input className="input" placeholder="Ссылка на товар или текст желания…" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn" disabled={busy}>{busy ? (previewing ? '🔍' : '…') : 'Добавить'}</button>
        </form>
        {/^https?:\/\//i.test(input) &&
          <div className="text-blush/40 text-xs mt-1">Подтянем фото и цену с указанной ссылки.</div>}
      </div>

      <div className="flex flex-col gap-2">
        {items.length === 0 && <div className="text-blush/50 text-center">Пока пусто — добавьте первое желание 💫</div>}
        {items.map((w) => (
          <div key={w.id} className={`card flex items-center gap-3 ${w.done ? 'opacity-60' : ''}`}>
            {w.image_url
              ? <img src={w.image_url} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0 bg-dusk/50" loading="lazy"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
              : <div className="w-16 h-16 rounded-xl bg-dusk/30 shrink-0 flex items-center justify-center text-blush/20 text-2xl">🛍</div>
            }
            {/* Название слева, цена — правее и по центру строки */}
            <div className="flex-1 min-w-0 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className={`font-medium truncate ${w.done ? 'line-through' : ''}`}>{w.title || w.text}</div>
                {w.url && <a href={w.url} target="_blank" rel="noreferrer" className="text-lilac text-[10px] underline">Открыть ↗</a>}
              </div>
              {w.price && <div className="text-rose font-bold text-base shrink-0 whitespace-nowrap pr-1">{w.price}</div>}
            </div>
            <span className="text-blush/40 text-[10px] shrink-0">{w.author_id === user?.id ? 'вы' : 'половинка'}</span>
            <button onClick={() => toggle(w)} className="text-xl shrink-0" title="Исполнено">{w.done ? '✅' : '⬜'}</button>
            <button onClick={() => del(w)} className="text-rose hover:underline text-xs shrink-0">✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}
