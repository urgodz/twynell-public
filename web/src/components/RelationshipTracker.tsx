import { useEffect, useMemo, useState } from 'react';
import { setRelationshipDate } from '../lib/data';
import { useSession } from '../lib/session';

function diff(from: Date, to: Date) {
  let years = to.getFullYear() - from.getFullYear();
  let months = to.getMonth() - from.getMonth();
  let days = to.getDate() - from.getDate();
  if (days < 0) { months -= 1; days += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
  if (months < 0) { years -= 1; months += 12; }
  const totalDays = Math.floor((to.getTime() - from.getTime()) / 86_400_000);
  return { years, months, days, totalDays };
}

const MILESTONES = [100, 365, 500, 1000, 1500, 2000, 3650];

export default function RelationshipTracker({ startDate }: { startDate: string | null | undefined }) {
  const { couple, refreshMe } = useSession();
  const [date, setDate] = useState(startDate ?? '');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDate(startDate ?? ''), [startDate]);

  const info = useMemo(() => (date ? diff(new Date(date), new Date()) : null), [date]);
  const milestone = info && MILESTONES.includes(info.totalDays);

  async function save() {
    if (!couple) return;
    setSaving(true);
    try { await setRelationshipDate(couple.id, date); await refreshMe(); setEditing(false); }
    finally { setSaving(false); }
  }

  return (
    <div className={`card text-center ${milestone ? 'animate-pulse ring-2 ring-rose' : ''}`}>
      {!date && !editing && (
        <button className="btn" onClick={() => setEditing(true)}>Указать дату начала отношений</button>
      )}
      {date && !editing && info && (
        <>
          <div className="text-sm text-blush/70 mb-1">Вместе уже</div>
          <div className="text-2xl font-display text-rose">
            {info.totalDays} дней
          </div>
          <div className="text-blush">
            {info.years} лет, {info.months} мес, {info.days} дн.
          </div>
          {milestone && <div className="mt-2 text-lilac">🎉 Круглая дата: {info.totalDays} дней!</div>}
          <button className="btn-ghost mt-3 text-sm" onClick={() => setEditing(true)}>Изменить дату</button>
        </>
      )}
      {editing && (
        <div className="flex flex-col gap-2 items-center">
          <input type="date" className="input max-w-xs" value={date} onChange={(e) => setDate(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn" disabled={saving || !date} onClick={save}>Сохранить</button>
            <button className="btn-ghost" onClick={() => setEditing(false)}>Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
}
