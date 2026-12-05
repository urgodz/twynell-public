import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { encryptBytes, decryptBytes, encryptText, decryptText } from '../lib/crypto';
import { listPhotos, uploadPhoto, downloadPhoto, deletePhoto, type PhotoMeta } from '../lib/data';
import UnlockGate from '../components/UnlockGate';

function PhotoCard({ meta, keyRef, onDelete }: { meta: PhotoMeta; keyRef: CryptoKey; onDelete: (m: PhotoMeta) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    let revoked: string | null = null;
    (async () => {
      const buf = await downloadPhoto(meta.object_path);
      const plain = await decryptBytes(keyRef, meta.iv, new Uint8Array(buf));
      revoked = URL.createObjectURL(new Blob([plain]));
      setUrl(revoked);
      if (meta.caption_cipher) {
        const [civ, ct] = meta.caption_cipher.split('.');
        if (civ && ct) setCaption(await decryptText(keyRef, civ, ct).catch(() => ''));
      }
    })();
    return () => { if (revoked) URL.revokeObjectURL(revoked); };
  }, [meta, keyRef]);

  return (
    <div className="card p-2">
      {url ? <img src={url} alt={caption} className="rounded-xl w-full h-48 object-cover" />
           : <div className="h-48 grid place-items-center text-blush/50">расшифровка…</div>}
      <div className="flex items-center justify-between mt-2 text-sm">
        <span className="text-blush/70">{caption || new Date(meta.created_at).toLocaleDateString()}</span>
        <button className="text-rose hover:underline" onClick={() => onDelete(meta)}>удалить</button>
      </div>
    </div>
  );
}

function AlbumInner() {
  const { couple, coupleKey } = useSession();
  const [photos, setPhotos] = useState<PhotoMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState('');

  const load = useCallback(async () => {
    if (!couple) return;
    setPhotos(await listPhotos(couple.id));
  }, [couple?.id]);
  useEffect(() => { void load(); }, [load]);

  async function upload(file: File) {
    if (!coupleKey || !couple) return;
    setBusy(true);
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const { iv, ciphertext } = await encryptBytes(coupleKey, data);
      let captionCipher: string | null = null;
      if (caption.trim()) {
        const c = await encryptText(coupleKey, caption.trim());
        captionCipher = `${c.iv}.${c.ciphertext}`;
      }
      await uploadPhoto(couple.id, ciphertext, iv, captionCipher);
      setCaption('');
      await load();
    } finally { setBusy(false); }
  }

  async function remove(m: PhotoMeta) {
    await deletePhoto(m.id, m.object_path);
    setPhotos((p) => p.filter((x) => x.id !== m.id));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-col gap-3">
        <div className="text-blush">Добавить фото в зашифрованный альбом</div>
        <input className="input" placeholder="Подпись (необязательно)" value={caption}
          onChange={(e) => setCaption(e.target.value)} />
        <input type="file" accept="image/*" disabled={busy}
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {busy && <div className="text-blush/60 text-sm">Шифрование и загрузка…</div>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {coupleKey && photos.map((p) => <PhotoCard key={p.id} meta={p} keyRef={coupleKey} onDelete={remove} />)}
      </div>
      {photos.length === 0 && <div className="text-blush/50 text-center">Альбом пуст.</div>}
    </div>
  );
}

export default function Album() {
  return <UnlockGate><AlbumInner /></UnlockGate>;
}
