import { useState } from 'react';

const DOCS: [string, string][] = [
  ['Пользовательское соглашение', '/legal/user-agreement.txt'],
  ['Политика конфиденциальности', '/legal/privacy.txt'],
  ['Согласие на обработку персональных данных', '/legal/personal-data.txt'],
  ['Согласие на обработку фотографий', '/legal/photos.txt'],
  ['Согласие на трансляцию экрана', '/legal/screen.txt'],
  ['Запрет пиратского контента', '/legal/piracy.txt'],
];

/**
 * Экран согласий перед регистрацией. Без отметки чекбоксов регистрация не идёт.
 * При подтверждении фиксируется IP (для юридической защиты) — берётся в Login.
 */
export default function ConsentModal({ onAccept, onCancel, busy }: { onAccept: () => void; onCancel: () => void; busy: boolean }) {
  const [agree, setAgree] = useState(false);
  const [age, setAge] = useState(false);

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 grid place-items-center p-4">
      <div className="card w-full max-w-md flex flex-col gap-3 animate-pop max-h-[90vh] overflow-y-auto">
        <div className="font-display text-rose text-xl">Согласия перед регистрацией</div>
        <p className="text-blush/70 text-sm">Пожалуйста, ознакомьтесь с документами и подтвердите согласие:</p>
        <ul className="flex flex-col gap-1 text-sm">
          {DOCS.map(([name, href]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noreferrer" className="text-lilac underline">{name} ↗</a>
            </li>
          ))}
        </ul>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>Я прочитал(а) и принимаю Пользовательское соглашение, Политику конфиденциальности и даю согласие на обработку персональных данных (в т.ч. фиксацию IP-адреса) и их трансграничную передачу.</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={age} onChange={(e) => setAge(e.target.checked)} />
          <span>Мне исполнилось 14 лет (для 14–18 лет — с согласия законных представителей).</span>
        </label>

        <div className="flex gap-2 mt-1">
          <button className="btn flex-1" disabled={!agree || !age || busy} onClick={onAccept}>
            {busy ? 'Регистрируем…' : 'Принимаю и зарегистрироваться'}
          </button>
          <button className="btn-ghost" disabled={busy} onClick={onCancel}>Отмена</button>
        </div>
      </div>
    </div>
  );
}
