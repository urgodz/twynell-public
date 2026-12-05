import { useRef, useState, type FC, type Ref } from 'react';

// <webview> — нестандартный тег Electron; обходим проверку intrinsic-элементов.
const WebView = 'webview' as unknown as FC<{ src: string; style?: React.CSSProperties; allowpopups?: string; ref?: Ref<any> }>;

const PRESETS: [string, string][] = [
  ['YouTube', 'https://www.youtube.com'],
  ['Rutube', 'https://rutube.ru'],
  ['VK Видео', 'https://vkvideo.ru'],
];

/**
 * Встроенный браузер для совместного просмотра.
 * В ДЕСКТОПЕ: настоящий <webview> — грузит любой сайт (на него не действуют
 * запреты iframe-встраивания). В ВЕБЕ: большинство видеосайтов встроить нельзя,
 * поэтому показываем инструкцию (открыть сайт в своей вкладке и шарить её).
 */
export default function WebBrowser({ onStream }: { onStream?: (url: string, mode?: string) => void }) {
  const isDesktop = !!window.twynell?.isDesktop;
  const [input, setInput] = useState('');
  const [initialUrl] = useState('about:blank');
  const [url, setUrl] = useState(initialUrl);
  const lastUrl = useRef(initialUrl);
  const wv = useRef<any>(null);

  function streamCurrent(mode?: string) {
    let u = '';
    try { u = wv.current?.getURL?.() || lastUrl.current; } catch { u = lastUrl.current; }
    if (!u || u === 'about:blank') return;
    lastUrl.current = u;
    onStream?.(u, mode);
  }

  // Единое поле: ссылка ИЛИ поисковый запрос. Если не похоже на URL — ищем на YouTube.
  function go(u: string) {
    let v = u.trim();
    if (!v) return;
    const looksLikeUrl = /^https?:\/\//i.test(v) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v);
    if (!looksLikeUrl) v = 'https://www.google.com/search?q=' + encodeURIComponent(v);
    else if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    setUrl(v); setInput(v); lastUrl.current = v;
  }

  if (!isDesktop) {
    return (
      <div className="card flex flex-col gap-3">
        <div className="font-display text-rose text-lg">🌐 Встроенный браузер — в приложении для ПК</div>
        <p className="text-blush/70 text-sm">
          В вебе видеосайты (YouTube/Rutube/VK) нельзя встроить во вкладку — они это запрещают.
          Поэтому встроенный браузер работает в **десктоп-приложении** (
          <span className="text-lilac">приложении для ПК</span>).
        </p>
        <p className="text-blush/70 text-sm">
          В браузерной версии: открой видео в обычной вкладке, затем «Просмотр» → «Я хост» →
          «Поделиться экраном/вкладкой» и выбери ту вкладку (с галочкой «Поделиться звуком вкладки»).
        </p>
      </div>
    );
  }

  const nav = (fn: 'goBack' | 'goForward' | 'reload') => { try { wv.current?.[fn](); } catch { /* not ready */ } };

  // Одно окно-браузер: тулбар (навигация + поиск/URL + пресеты) приклеен сверху,
  // ниже — webview во всю высоту. Поиск и просмотр — в одном и том же окне.
  return (
    <div className="card p-0 overflow-hidden flex flex-col h-full">
      <div className="flex items-center gap-2 p-2 border-b border-lilac/15 flex-wrap">
        <button className="btn-ghost text-xs px-2" onClick={() => nav('goBack')} title="Назад">◀</button>
        <button className="btn-ghost text-xs px-2" onClick={() => nav('goForward')} title="Вперёд">▶</button>
        <button className="btn-ghost text-xs px-2" onClick={() => nav('reload')} title="Обновить">⟳</button>
        <form onSubmit={(e) => { e.preventDefault(); go(input); }} className="flex-1 flex gap-2 min-w-[200px]">
          <input className="input" value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Найти видео или вставить ссылку…" />
          <button className="btn px-3">Найти</button>
        </form>
        {PRESETS.map(([name, u]) => (
          <button key={name} className="btn-ghost text-xs" onClick={() => go(u)}>{name}</button>
        ))}
        {onStream && (
          <>
            <button className="btn text-xs px-2 shrink-0" style={{ background: 'rgb(245 158 11)' }}
              onClick={() => streamCurrent('auto')} title="YouTube / VK / Rutube — извлечь видео (лучшее качество, без лагов)">
              🖥 Видео
            </button>
            <button className="btn text-xs px-2 shrink-0"
              onClick={() => streamCurrent('page')} title="Транслировать страницу целиком — сам выберешь плеер/озвучку/fullscreen кликами по видео">
              🎬 Страница
            </button>
          </>
        )}
      </div>
      <WebView ref={wv} src={lastUrl.current} allowpopups="true"
        style={{ width: '100%', flex: '1 1 auto', display: 'inline-flex', minHeight: 0 }} />
    </div>
  );
}
