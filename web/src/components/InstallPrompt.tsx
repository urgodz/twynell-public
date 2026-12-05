import { useEffect, useState } from 'react';

const APK = 'https://downloads.example.com/Twynell.apk';

const EXE = 'https://downloads.example.com/Twynell-Setup.exe';

const DISMISS_KEY = 'twynell.install.dismissed';

type OS = 'ios' | 'android' | 'windows' | 'other';

function detectOS(): OS {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  if (/windows|win32|win64/i.test(ua)) return 'windows';
  return 'other';
}

/**
 * Баннер «получить приложение» по типу устройства:
 *  • Android → скачать .apk   • Windows → скачать .exe
 *  • iOS → подсказка «на экран Домой» (Safari)   • прочее → ссылки на загрузки
 */
export default function InstallPrompt() {
  const [os, setOs] = useState<OS | null>(null);

  useEffect(() => {
    if (localStorage.getItem(DISMISS_KEY)) return;

    // Показываем баннер ТОЛЬКО в обычном вебе-браузере. Скрываем во всех
    // упакованных версиях, где «скачать» бессмысленно:
    const ua = navigator.userAgent;
    const isDesktopApp = !!window.twynell?.isDesktop;                         // Electron
    const isTWA = document.referrer.startsWith('android-app://')             // Android TWA
      || new URLSearchParams(location.search).get('utm_source') === 'trusted-web-activity';
    const isStandalone =
      (typeof (navigator as any).standalone === 'boolean' && (navigator as any).standalone) // iOS PWA
      || window.matchMedia('(display-mode: standalone)').matches             // установленная PWA
      || window.matchMedia('(display-mode: fullscreen)').matches
      || window.matchMedia('(display-mode: minimal-ui)').matches;
    const isWebView = /\bwv\b/.test(ua) || /; wv\)/.test(ua);                 // прочие webview-обёртки

    if (isDesktopApp || isTWA || isStandalone || isWebView) return;           // уже «приложение»
    setOs(detectOS());
  }, []);

  function dismiss() { localStorage.setItem(DISMISS_KEY, '1'); setOs(null); }

  if (!os) return null;

  const isSafari = /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios|chrome|android/i.test(navigator.userAgent);

  return (
    <div className="fixed bottom-3 inset-x-3 z-[60] card flex items-center gap-3 shadow-2xl border border-rose/40 animate-pop">
      <div className="text-3xl">{os === 'ios' ? '📲' : os === 'android' ? '🤖' : os === 'windows' ? '🖥' : '⬇️'}</div>
      <div className="flex-1 text-sm">
        {os === 'ios' && (isSafari
          ? <><b>Установи Twynell на экран «Домой»</b> — нажми <b>Поделиться</b> ⬆️ внизу Safari → <b>«На экран “Домой”»</b>. Откроется как приложение.</>
          : <><b>Установка на iPhone — через Safari.</b> Открой этот сайт в Safari, затем Поделиться → «На экран “Домой”».</>)}
        {os === 'android' && <><b>Установить Twynell на Android</b> — скачай приложение (.apk).</>}
        {os === 'windows' && <><b>Установить Twynell на Windows</b> — скачай установщик.</>}
        {os === 'other' && <><b>Получить приложение Twynell</b> — выбери свою платформу.</>}
      </div>

      {os === 'android' && <a className="btn text-sm" href={APK} download>Скачать .apk</a>}
      {os === 'windows' && <a className="btn text-sm" href={EXE} download>Скачать .exe</a>}
      {os === 'other' && (
        <span className="flex gap-2">
          <a className="btn-ghost text-xs" href={EXE} download>Windows</a>
          <a className="btn-ghost text-xs" href={APK} download>Android</a>
        </span>
      )}
      <button className="btn-ghost text-sm" onClick={dismiss}>Позже</button>
    </div>
  );
}
