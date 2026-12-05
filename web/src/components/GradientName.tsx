// Градиентные («переливающиеся») ники для ролей выше VIP.
// 'dev' (розово-красный) зарезервирован за создателем.
export const NAME_GRADIENTS: Record<string, string> = {
  g1: 'linear-gradient(90deg,#ff6b9d,#b388ff,#ff6b9d)', // розово-фиолетовый
  g2: 'linear-gradient(90deg,#f59e0b,#fde68a,#f59e0b)', // золото
  g3: 'linear-gradient(90deg,#22d3ee,#3b82f6,#22d3ee)', // океан
  g4: 'linear-gradient(90deg,#fb923c,#f472b6,#fb923c)', // закат
  g5: 'linear-gradient(90deg,#34d399,#14b8a6,#34d399)', // изумруд
  dev: 'linear-gradient(90deg,#ff2d55,#ff6b9d,#ff2d55)', // розово-красный (создатель)
};

export const GRADIENT_LABELS: Record<string, string> = {
  g1: 'Аметист', g2: 'Золото', g3: 'Океан', g4: 'Закат', g5: 'Изумруд', dev: 'Создатель',
};

/** Ник с градиентной заливкой текста (переливается). Если цвет не задан — обычный текст.
 *  Размер шрифта адаптивный: короткие ники крупнее, длинные — мельче. */
export default function GradientName({ name, color, className = '' }: { name: string; color?: string | null; className?: string }) {
  const g = color ? NAME_GRADIENTS[color] : undefined;
  const len = name.length;
  const autoSize = className ? '' : (len <= 3 ? 'text-sm sm:text-base' : len <= 7 ? 'text-xs sm:text-sm' : 'text-[11px] sm:text-xs');
  const sizeClass = className || autoSize;
  if (!g) return <span className={`${className} ${sizeClass}`}>{name}</span>;
  return (
    <span
      className={`${className} ${sizeClass} animate-shimmer font-semibold`}
      style={{ backgroundImage: g, backgroundSize: '200% auto', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}
    >
      {name}
    </span>
  );
}
