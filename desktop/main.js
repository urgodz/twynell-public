const { app, BrowserWindow, shell, session, desktopCapturer, ipcMain, Tray, Menu, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { startServer } = require('./server');

// Имя для системных уведомлений Windows (иначе показывается electron.app.…).
app.setAppUserModelId('app.twynell.desktop');

// Один экземпляр: вторая копия не запускается (иначе занят фиксированный порт
// внутреннего сервера → сломался бы стабильный origin и «запомнить меня»).
// Вместо запуска второй копии — показываем уже открытое окно.
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
  });
}

let tray = null;
let isQuiting = false;
let trayNotified = false;

// DRM-режим (переключаемый). По умолчанию аппаратное ускорение ВКЛЮЧЕНО → плавно,
// и YouTube/Rutube/VK захватываются нормально. Для жёсткого DRM (Netflix/Кинопоиск)
// пользователь включает DRM-режим: создаётся флаг, приложение перезапускается с
// выключенным ускорением (софт-декод захватывает DRM, но картинка тяжелее).
let drmFlag = '';
try { drmFlag = path.join(app.getPath('appData'), 'twynell-drm.flag'); } catch { /* ignore */ }
const drmMode = !!drmFlag && fs.existsSync(drmFlag);
if (drmMode) app.disableHardwareAcceleration();

ipcMain.handle('set-drm', (_e, on) => {
  try { if (on) fs.writeFileSync(drmFlag, '1'); else if (fs.existsSync(drmFlag)) fs.rmSync(drmFlag); } catch { /* ignore */ }
  app.relaunch();
  app.exit(0);
});
ipcMain.handle('get-drm', () => drmMode);

// Превью товара по ссылке (Amazon/AliExpress/Wildberries…): главный процесс
// тянет HTML без ограничений CORS и достаёт og-метатеги + цену (best-effort).
ipcMain.handle('link-preview', async (_e, url) => {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'ru,en' },
      redirect: 'follow',
    });
    const html = (await res.text()).slice(0, 600_000);
    const meta = (prop) => {
      const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i'));
      if (!tag) return null;
      const c = tag[0].match(/content=["']([^"']*)["']/i);
      return c ? c[1] : null;
    };
    const title = meta('og:title') || (html.match(/<title[^>]*>([^<]+)</i)?.[1] ?? null);
    const image = meta('og:image:secure_url') || meta('og:image') || meta('twitter:image');
    let price = meta('product:price:amount') || meta('og:price:amount');
    if (!price) price = html.match(/"price"\s*:\s*"?([\d][\d .,]{0,12})/i)?.[1] ?? null;
    const currency = meta('product:price:currency') || meta('og:price:currency') || '';
    return {
      url, title: title?.trim() ?? null, image: image ?? null,
      price: price ? (price.trim() + (currency ? ' ' + currency : '')) : null,
    };
  } catch (e) {
    return { url, error: String(e && e.message ? e.message : e) };
  }
});

// Где лежит собранный веб: в разработке — ../web/dist, в установленном
// приложении — extraResources (resources/web).
function webRoot() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'web')
    : path.join(__dirname, '..', 'web', 'dist');
}

let serverRef = null;

async function createWindow() {
  const { port, server } = await startServer(webRoot());
  serverRef = server;

  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 420,
    minHeight: 600,
    backgroundColor: '#13101c',
    title: 'Twynell',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      // Безопасные дефолты Electron: рендерер без доступа к Node.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Встроенный браузер (<webview>) для вкладки «Web»: грузит ЛЮБОЙ сайт
      // (YouTube/Rutube/VK) — на него не действуют запреты iframe-встраивания.
      webviewTag: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Захват для совместного просмотра. Отдаём ОКНО самого приложения, а не весь
  // экран → у зрителей видно ТОЛЬКО вкладку Twynell: другие приложения поверх,
  // другие окна и панель задач НЕ попадают в трансляцию (Windows Graphics.Capture
  // снимает буфер самого окна, а не область экрана). + системный звук (loopback).
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['window', 'screen'] }).then((sources) => {
      const appWin = sources.find((s) => /twynell/i.test(s.name));
      const screen = sources.find((s) => s.id.startsWith('screen:'));
      callback({ video: appWin || screen || sources[0], audio: 'loopback' });
    }).catch(() => callback({}));
  }, { useSystemPicker: false });

  // Внешние ссылки — в системный браузер, а не внутри окна.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Закрытие окна (крестик) = сворачивание в трей. БЕЗ трея (не создался) —
  // обычное закрытие, чтобы приложение нельзя было «потерять» в фоне.
  win.on('close', (e) => {
    if (isQuiting || !tray) return;
    e.preventDefault();
    win.hide();
    if (!trayNotified) {
      trayNotified = true;
      if (Notification.isSupported()) {
        new Notification({
          title: 'Twynell свернулось в трей',
          body: 'Приложение работает в фоне (значок в трее у часов). Чтобы выйти полностью — ПКМ по значку → «Выход».',
        }).show();
      }
    }
  });

  // ВАЖНО: сперва грузим интерфейс, и только потом — трей (ошибки трея не
  // должны блокировать запуск приложения; раньше это давало чёрный экран).
  win.loadURL(`http://127.0.0.1:${port}/`);
  try { createTray(win); } catch (e) { console.warn('Tray не создан:', e?.message); }
}

// Иконка: в установленном приложении лежит в resources/ (extraResources),
// в разработке — в desktop/build/.
function trayIconPath() {
  const packaged = path.join(process.resourcesPath || '', 'icon.ico');
  const dev = path.join(__dirname, 'build', 'icon.ico');
  return fs.existsSync(packaged) ? packaged : dev;
}

function createTray(win) {
  if (tray) return;
  const iconFile = trayIconPath();
  if (!fs.existsSync(iconFile)) { console.warn('Tray icon не найден:', iconFile); return; }
  tray = new Tray(iconFile);
  tray.setToolTip('Twynell 💞');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть Twynell', click: () => { win.show(); win.focus(); } },
    { type: 'separator' },
    { label: 'Выход', click: () => { isQuiting = true; app.quit(); } },
  ]));
  tray.on('click', () => { win.isVisible() ? win.focus() : win.show(); });
}

// AdBlock для встроенного браузера: блокировщик на уровне сессии (EasyList +
// трекеры). Работает для <webview> (он использует defaultSession).
async function enableAdblock() {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const fetchFn = globalThis.fetch || require('cross-fetch');
    // Кэшируем движок на диск → надёжная и быстрая загрузка (и офлайн после первого раза).
    const cachePath = path.join(app.getPath('userData'), 'adblock-engine.bin');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetchFn, {
      path: cachePath,
      read: async (p) => fs.readFile(p),
      write: async (p, data) => fs.writeFile(p, data),
    });
    blocker.enableBlockingInSession(session.defaultSession);
    console.log('AdBlock включён');
  } catch (e) {
    console.warn('AdBlock не загрузился (необязательно):', e?.message);
  }
}

app.whenReady().then(async () => {
  if (!hasInstanceLock) return; // вторая копия — окно не создаём
  await enableAdblock();
  createWindow();
});

app.on('before-quit', () => { isQuiting = true; serverRef?.close(); });

app.on('window-all-closed', () => {
  // С треем окно прячется (не уничтожается), так что обычно сюда не попадаем.
  if (process.platform !== 'darwin') { serverRef?.close(); app.quit(); }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
