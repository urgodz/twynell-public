import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import { getCoupleMoods, type MoodEntry } from '../lib/data';
import MoodPicker from '../components/MoodPicker';
import RelationshipTracker from '../components/RelationshipTracker';
import CoupleSetup from './CoupleSetup';

export default function Home() {
  const { user, couple } = useSession();
  const [moods, setMoods] = useState<MoodEntry[]>([]);

  async function load() {
    if (!couple) return;
    setMoods(await getCoupleMoods(couple.id));
  }
  useEffect(() => { void load(); }, [couple?.id]);

  if (!couple) return <CoupleSetup />;

  return (
    <div className="flex flex-col gap-4">
      <RelationshipTracker startDate={couple.relationshipStartDate} />

      <div className="grid sm:grid-cols-2 gap-4">
        <MoodPicker onSet={() => void load()} />
        <div className="card">
          <div className="text-sm text-blush/70 mb-2">Настроения пары</div>
          {moods.length === 0 && <div className="text-blush/50 text-sm">Пока никто не выбрал настроение.</div>}
          <ul className="flex flex-col gap-2">
            {moods.map((m) => (
              <li key={m.user_id} className="flex items-center gap-2">
                <span className="text-2xl">{m.emoji}</span>
                <span className="font-semibold">{m.display_name === user?.displayName ? 'Вы' : m.display_name}</span>
                {m.label && <span className="text-blush/70">— {m.label}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <Link to="/couple" className="card text-center hover:ring-1 hover:ring-rose transition">
        💞 Открыть вкладку «Пара» — фото половинки, отсчёт до дат и виш-лист
      </Link>

      {!couple.partner && couple.inviteCode && (
        <div className="card text-center">
          <div className="text-blush">Пригласите партнёра кодом:</div>
          <div className="text-lilac text-xl font-mono select-all">{couple.inviteCode}</div>
        </div>
      )}
    </div>
  );
}
