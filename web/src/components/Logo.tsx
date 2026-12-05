/**
 * Векторный логотип Twynell: два переплетённых сердца (пара) с градиентом,
 * который подхватывает цвета текущей темы (CSS-переменные --c-rose/--c-lilac).
 * Временный логотип на этапе MVP — легко заменить на финальный.
 */
const HEART =
  'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 ' +
  '4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';

export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="Twynell" role="img">
      <defs>
        <linearGradient id="g-rose" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" style={{ stopColor: 'rgb(var(--c-rose))' }} />
          <stop offset="100%" style={{ stopColor: 'rgb(var(--c-blush))' }} />
        </linearGradient>
        <linearGradient id="g-lilac" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" style={{ stopColor: 'rgb(var(--c-lilac))' }} />
          <stop offset="100%" style={{ stopColor: 'rgb(var(--c-rose))' }} />
        </linearGradient>
      </defs>
      {/* заднее сердце (партнёр) */}
      <g transform="translate(13 9) scale(0.82)" opacity="0.85">
        <path d={HEART} fill="url(#g-lilac)" />
      </g>
      {/* переднее сердце */}
      <g transform="translate(3 5) scale(0.92)">
        <path d={HEART} fill="url(#g-rose)" />
      </g>
    </svg>
  );
}

export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark size={size} />
      <span className="font-display text-2xl tracking-tight">
        <span className="text-rose">Twy</span>
        <span className="text-blush">nell</span>
      </span>
    </div>
  );
}
