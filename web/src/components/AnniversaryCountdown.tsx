/** Обратный отсчёт до ближайших «круглых» дат пары. */
export default function AnniversaryCountdown({ startDate }: { startDate?: string | null }) {
  if (!startDate) return null;
  const start = new Date(startDate);
  const today = new Date();
  const totalDays = Math.floor((today.getTime() - start.getTime()) / 86_400_000);

  // Ближайшая «сотня» дней.
  const nextHundred = (Math.floor(totalDays / 100) + 1) * 100;
  const daysToHundred = nextHundred - totalDays;

  // Ближайшая годовщина.
  const years = today.getFullYear() - start.getFullYear();
  let nextAnniv = new Date(start); nextAnniv.setFullYear(start.getFullYear() + years);
  if (nextAnniv < today) nextAnniv.setFullYear(nextAnniv.getFullYear() + 1);
  const annivYears = nextAnniv.getFullYear() - start.getFullYear();
  const daysToAnniv = Math.ceil((nextAnniv.getTime() - today.getTime()) / 86_400_000);

  return (
    <div className="card grid grid-cols-2 gap-3 text-center">
      <div>
        <div className="text-3xl font-display text-rose">{daysToHundred}</div>
        <div className="text-blush/70 text-sm">дней до {nextHundred} 💯</div>
      </div>
      <div>
        <div className="text-3xl font-display text-lilac">{daysToAnniv}</div>
        <div className="text-blush/70 text-sm">дней до {annivYears} {annivYears === 1 ? 'года' : 'лет'} вместе 🎉</div>
      </div>
    </div>
  );
}
