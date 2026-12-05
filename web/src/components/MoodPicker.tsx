import { useState } from 'react';
import { setMood } from '../lib/data';

const EMOJIS = ['😊', '😢', '😍', '🎉', '😴', '🥰', '😘', '🤗', '😜', '🥺'];

export default function MoodPicker({ onSet }: { onSet?: (emoji: string, label: string) => void }) {
  const [emoji, setEmoji] = useState('😊');
  const [label, setLabel] = useState('');

  async function save() {
    await setMood(emoji, label);
    onSet?.(emoji, label);
  }

  return (
    <div className="card">
      <div className="text-sm text-blush/70 mb-2">Моё настроение</div>
      <div className="flex flex-wrap gap-2 mb-3">
        {EMOJIS.map((e) => (
          <button key={e} onClick={() => setEmoji(e)}
            className={`text-2xl rounded-lg p-1 ${emoji === e ? 'bg-rose/30 ring-1 ring-rose' : 'hover:bg-lilac/10'}`}>
            {e}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="input" placeholder="Например: Скучаю…" maxLength={60}
          value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn" onClick={save}>Готово</button>
      </div>
    </div>
  );
}
