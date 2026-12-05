import { useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { uploadAvatar } from '../lib/data';

/** Кружок-аватар с кнопкой загрузки. Меняет аватар текущего профиля. */
export default function AvatarEditor({ size = 84 }: { size?: number }) {
  const { user, refreshMe } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(file: File) {
    setBusy(true);
    try { await uploadAvatar(file); await refreshMe(); } finally { setBusy(false); }
  }

  return (
    <button type="button" onClick={() => fileRef.current?.click()}
      className="relative rounded-full ring-2 ring-rose overflow-hidden shrink-0 group"
      style={{ width: size, height: size }} title="Сменить аватар">
      {user?.avatarUrl
        ? <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
        : <div className="w-full h-full grid place-items-center bg-dusk text-3xl">🙂</div>}
      <span className="absolute inset-0 bg-night/50 opacity-0 group-hover:opacity-100 grid place-items-center text-xs text-white">
        {busy ? '…' : 'Фото'}
      </span>
      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
    </button>
  );
}
