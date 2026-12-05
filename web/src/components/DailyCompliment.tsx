import { useState } from 'react';

const COMPLIMENTS = [
  'С тобой каждый день становится теплее ☀️',
  'Ты — лучшее, что со мной случилось 💞',
  'Твоя улыбка делает этот мир ярче ✨',
  'Я выбираю тебя снова и снова 🌹',
  'Рядом с тобой я дома 🏡',
  'Ты вдохновляешь меня быть лучше 🌟',
  'Моё любимое место — твои объятия 🤗',
  'Спасибо, что ты есть 💝',
];

export default function DailyCompliment() {
  const today = new Date();
  const dayIdx = Math.floor((today.getTime() - new Date(today.getFullYear(), 0, 0).getTime()) / 86_400_000);
  const [idx, setIdx] = useState(dayIdx % COMPLIMENTS.length);

  return (
    <div className="card text-center bg-gradient-to-br from-rose/10 to-lilac/10">
      <div className="text-blush/60 text-xs mb-1">Комплимент дня</div>
      <div className="font-display text-lg text-blush">{COMPLIMENTS[idx]}</div>
      <button className="text-rose text-xs mt-2 hover:underline" onClick={() => setIdx((idx + 1) % COMPLIMENTS.length)}>ещё 💗</button>
    </div>
  );
}
