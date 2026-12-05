import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { listPartnerPhotos, uploadPartnerPhoto } from '../lib/data';

// Кружки-стикеры: фото второй половинки, наложенные друг на друга с краю.
export default function PartnerStickers() {
  const { couple } = useSession();
  const [urls, setUrls] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (couple) setUrls(await listPartnerPhotos(couple.id));
  }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function add(file: File) {
    if (!couple) return;
    await uploadPartnerPhoto(couple.id, file);
    await load();
  }

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center">
        {urls.map((u, i) => (
          <img key={i} src={u} alt="" className="w-14 h-14 rounded-full object-cover ring-2 ring-rose shadow-lg"
            style={{ marginLeft: i === 0 ? 0 : -18, zIndex: urls.length - i }} />
        ))}
      </div>
      <button onClick={() => fileRef.current?.click()}
        className="w-14 h-14 rounded-full border-2 border-dashed border-lilac/50 text-blush text-2xl hover:bg-lilac/10">＋</button>
      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => e.target.files?.[0] && add(e.target.files[0])} />
      {urls.length === 0 && <span className="text-blush/50 text-sm">Добавьте фото вашей половинки 💞</span>}
    </div>
  );
}
