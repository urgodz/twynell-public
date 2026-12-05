import { useMemo } from 'react';

/** Декоративные плавающие сердечки на фоне (романтический акцент). */
export default function HeartsBackground({ count }: { count?: number }) {
  // На телефоне меньше сердечек — чтобы не лагало (особенно из-за блюра карточек).
  const n = count ?? (typeof window !== 'undefined' && window.innerWidth < 640 ? 7 : 14);
  const hearts = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        size: 10 + Math.random() * 26,
        duration: 12 + Math.random() * 16,
        delay: -Math.random() * 20,
      })),
    [n],
  );

  return (
    <div className="hearts" aria-hidden="true">
      {hearts.map((h) => (
        <span
          key={h.id}
          className="animate-floatUp"
          style={{
            left: `${h.left}%`,
            fontSize: `${h.size}px`,
            animationDuration: `${h.duration}s`,
            animationDelay: `${h.delay}s`,
            willChange: 'transform',
          }}
        >
          ♥
        </span>
      ))}
    </div>
  );
}
