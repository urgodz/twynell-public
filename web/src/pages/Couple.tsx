import { useSession } from '../lib/session';
import PartnerStickers from '../components/PartnerStickers';
import AnniversaryCountdown from '../components/AnniversaryCountdown';
import RelationshipTracker from '../components/RelationshipTracker';
import DailyCompliment from '../components/DailyCompliment';
import HugKiss from '../components/HugKiss';
import DailyQuestion from '../components/DailyQuestion';
import ImportantDates from '../components/ImportantDates';
import LoveNotes from '../components/LoveNotes';
import MemoryJar from '../components/MemoryJar';
import BucketList from '../components/BucketList';
import Wishlist from './Wishlist';

/** Хаб пары: всё романтическое в одном месте. */
export default function Couple() {
  const { couple } = useSession();
  if (!couple) return <div className="card">Сначала создайте пару на «Главной».</div>;

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex items-center justify-between gap-4 flex-wrap">
        <PartnerStickers />
      </div>
      <RelationshipTracker startDate={couple.relationshipStartDate} />
      <AnniversaryCountdown startDate={couple.relationshipStartDate} />
      <DailyCompliment />
      <HugKiss />
      <DailyQuestion />

      {/* Две колонки на широких экранах */}
      <div className="grid lg:grid-cols-2 gap-4">
        <ImportantDates />
        <BucketList />
        <LoveNotes />
        <MemoryJar />
      </div>

      <Wishlist />
    </div>
  );
}
