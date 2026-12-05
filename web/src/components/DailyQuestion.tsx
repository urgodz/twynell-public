import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { getDailyAnswers, setDailyAnswer, type DailyAnswer } from '../lib/data';

const QUESTIONS = [
  'За что ты сегодня благодарен(а) партнёру?',
  'Какое наше совместное воспоминание самое тёплое?',
  'О чём ты мечтаешь для нас в этом году?',
  'Что во мне заставляет тебя улыбаться?',
  'Куда бы ты хотел(а) поехать вместе?',
  'Какой момент сегодня был лучшим?',
  'Что я могу сделать, чтобы тебе было лучше?',
  'Какая твоя любимая наша традиция?',
  'Что бы ты хотел(а), чтобы мы делали чаще?',
  'Какое слово описывает нас сегодня?',
];

export default function DailyQuestion() {
  const { couple, user } = useSession();
  const today = new Date(); const qkey = today.toISOString().slice(0, 10);
  const dayIdx = Math.floor((today.getTime() - new Date(today.getFullYear(), 0, 0).getTime()) / 86_400_000);
  const question = QUESTIONS[dayIdx % QUESTIONS.length];

  const [answers, setAnswers] = useState<DailyAnswer[]>([]);
  const [draft, setDraft] = useState('');

  const load = useCallback(async () => { if (couple) setAnswers(await getDailyAnswers(couple.id, qkey)); }, [couple?.id, qkey]);
  useEffect(() => { void load(); }, [load]);

  const mine = answers.find((a) => a.user_id === user?.id);
  const partner = answers.find((a) => a.user_id !== user?.id);

  async function save() {
    if (!couple || !draft.trim()) return;
    await setDailyAnswer(couple.id, qkey, draft.trim()); setDraft(''); await load();
  }

  return (
    <div className="card flex flex-col gap-2">
      <div className="font-display text-rose">❓ Вопрос дня</div>
      <div className="text-blush">{question}</div>
      {mine ? (
        <>
          <div className="text-sm"><b>Вы:</b> {mine.answer}</div>
          <div className="text-sm">{partner ? <><b>Половинка:</b> {partner.answer}</> : <span className="text-blush/50">Половинка ещё не ответила…</span>}</div>
        </>
      ) : (
        <div className="flex gap-2">
          <input className="input" placeholder="Ваш ответ…" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn" onClick={save}>Ответить</button>
        </div>
      )}
    </div>
  );
}
