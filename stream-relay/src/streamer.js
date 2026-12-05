import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import url from 'node:url';

const HLS_DIR = '/var/www/twynell/hls';
const STREAMS = new Map();

const ROOM_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FFMPEG_THREADS = Number(process.env.FFMPEG_THREADS || 2);
const MAX_STREAMS = Number(process.env.MAX_STREAMS || 4);
const PROXY_TTL_MS = 6 * 60 * 60 * 1000;

// Рендер-захват (тяжёлый: Xvfb+Chrome+ffmpeg). Лимит ниже общего MAX_STREAMS.
const MAX_CAPTURE = Number(process.env.MAX_CAPTURE || 2);
const CHROME_PATH = process.env.PUPPETEER_EXECUTABLE_PATH || 'chromium';
const CAP_W = 1280, CAP_H = 720;

function isValidRoom(roomId) { return typeof roomId === 'string' && ROOM_RE.test(roomId); }
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, env) => new Promise((res) => execFile(cmd, args, { env: env || process.env }, (e, out, err) => res({ e, out: (out || '').toString(), err: (err || '').toString() })));

const YTDLP_FORMAT = 'bestvideo[height<=1440][vcodec!*=av01]+bestaudio/best[height<=1440][vcodec!*=av01]/best[height<=1440]/best';

// ════════════════════════════════════════════════════════════════════════════
// ТИР 3 — Серверный РЕНДЕР-ЗАХВАТ любого сайта (лордфильм и т.п.).
// Сервер сам открывает страницу в реальном Chrome на виртуальном экране (Xvfb),
// жмёт play и захватывает КАРТИНКУ+ЗВУК (ffmpeg x11grab + PulseAudio) → HLS.
// Работает с ЛЮБЫМ сайтом, потому что пишем пиксели, а не угадываем ссылку.
// ════════════════════════════════════════════════════════════════════════════

const PA_ENV = () => ({ ...process.env, HOME: '/tmp', XDG_RUNTIME_DIR: '/tmp/pulse-rt' });
let paReady = false;
async function ensurePulse() {
  if (paReady) return;
  try { fs.mkdirSync('/tmp/pulse-rt', { recursive: true }); fs.chmodSync('/tmp/pulse-rt', 0o700); } catch { /* */ }
  await run('pulseaudio', ['--start', '--exit-idle-time=-1', '--log-target=stderr'], PA_ENV());
  await delay(900);
  paReady = true;
}

const usedSlots = new Set();
function allocSlot() { for (let i = 0; i < MAX_CAPTURE; i++) if (!usedSlots.has(i)) { usedSlots.add(i); return i; } return -1; }

async function captureWithBrowser(roomId, pageUrl, resolve, reject, roomDir) {
  const slot = allocSlot();
  if (slot < 0) return reject(new Error('сервер занят (нет свободных слотов рендера)'));

  const display = `:${100 + slot}`;
  const sink = `twy${slot}`;
  const udd = `/tmp/twychrome${slot}`;
  const env = { ...process.env, DISPLAY: display, HOME: '/tmp', XDG_RUNTIME_DIR: '/tmp/pulse-rt', PULSE_SINK: sink };

  let xvfb = null, browser = null, sinkModule = '', done = false;
  const ff = { proc: null, crop: null }; // текущий ffmpeg (пересоздаётся при обрезке плеера)
  const cleanup = () => {
    try { ff.proc && ff.proc.kill('SIGKILL'); } catch { /* */ }
    (async () => { try { browser && await browser.close(); } catch { /* */ } })();
    try { xvfb && xvfb.kill('SIGKILL'); } catch { /* */ }
    if (sinkModule) run('pactl', ['unload-module', sinkModule], env);
    try { fs.rmSync(udd, { recursive: true, force: true }); } catch { /* */ }
    usedSlots.delete(slot);
  };

  try {
    fs.mkdirSync(roomDir, { recursive: true });
    for (const f of fs.readdirSync(roomDir)) try { fs.unlinkSync(path.join(roomDir, f)); } catch { /* */ }
    await ensurePulse();

    // 1) Виртуальный экран
    xvfb = spawn('Xvfb', [display, '-screen', '0', `${CAP_W}x${CAP_H}x24`, '-nolisten', 'tcp', '-ac'], { stdio: 'ignore', env });
    await delay(1800);
    console.log(`[cap ${roomId.slice(0,8)}] xvfb ${display}`);

    // 2) Свой null-sink под этот стрим + захват его монитора
    const ld = await run('pactl', ['load-module', 'module-null-sink', `sink_name=${sink}`, `sink_properties=device.description=${sink}`], env);
    sinkModule = (ld.out || '').trim().split('\n').pop().trim();
    console.log(`[cap ${roomId.slice(0,8)}] sink ${sink} module=${sinkModule} ${ld.e ? 'ERR:'+ld.e.message : ''}`);

    // 3) Реальный Chrome на этом экране (через puppeteer-extra + блокировка рекламы)
    const pe = (await import('puppeteer-extra')).default;
    const Adblock = (await import('puppeteer-extra-plugin-adblocker')).default;
    pe.use(Adblock({ blockTrackers: true }));
    browser = await pe.launch({
      headless: false,
      executablePath: CHROME_PATH,
      env,
      args: [
        '--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', '--kiosk', '--start-fullscreen',
        '--autoplay-policy=no-user-gesture-required', `--window-size=${CAP_W},${CAP_H}`,
        '--window-position=0,0', `--user-data-dir=${udd}`, '--disable-notifications',
        '--disable-features=Translate,site-per-process', '--mute-audio=false',
      ],
      defaultViewport: null,
    });
    const pages = await browser.pages();
    const page = pages[0] || await browser.newPage();
    await page.setViewport({ width: CAP_W, height: CAP_H });
    // Пиратские сайты открывают pop-under рекламу → сразу закрываем лишние вкладки.
    browser.on('targetcreated', async (t) => {
      try { if (t.type() === 'page') { const p = await t.page(); if (p && p !== page) await p.close().catch(() => {}); } } catch { /* */ }
    });

    console.log(`[cap ${roomId.slice(0,8)}] chrome up, navigating…`);
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => console.log(`[cap ${roomId.slice(0,8)}] goto: ${e.message.slice(0,60)}`));
    await delay(3000);

    // Мягкий автозапуск: ТОЛЬКО play()/unmute для same-origin <video>. Раньше был
    // «слепой клик по центру», который попадал по рекламе. Теперь основной плеер,
    // озвучку и fullscreen выбирает ХОЗЯИН — кликами прямо по стриму (controlStream).
    for (const fr of page.frames()) {
      try { await fr.evaluate(() => { document.querySelectorAll('video').forEach((v) => { try { v.muted = false; v.volume = 1; const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* */ } }); }); } catch { /* cross-origin */ }
    }

    // 4) Захват экрана+звука → HLS. Короткие сегменты (1с) → меньше задержка.
    //    crop (необязательно) — обрезка картинки до выбранного хостом плеера.
    const playlist = path.join(roomDir, 'playlist.m3u8');
    const buildFfmpeg = (crop) => {
      const vf = crop
        ? ['-vf', `crop=${Math.max(2, Math.round(crop.w * CAP_W))}:${Math.max(2, Math.round(crop.h * CAP_H))}:${Math.round(crop.x * CAP_W)}:${Math.round(crop.y * CAP_H)},scale=${CAP_W}:${CAP_H}`]
        : [];
      const p = spawn('ffmpeg', [
        '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${CAP_W}x${CAP_H}`, '-framerate', '25', '-i', display,
        '-f', 'pulse', '-i', `${sink}.monitor`,
        ...vf,
        '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '25',
        '-threads', String(FFMPEG_THREADS), '-c:a', 'aac', '-b:a', '128k',
        '-f', 'hls', '-hls_time', '1', '-hls_list_size', '8', '-hls_flags', 'delete_segments+append_list',
        '-hls_segment_filename', path.join(roomDir, 'seg_%05d.ts'), playlist,
      ], { stdio: ['ignore', 'pipe', 'pipe'], env });
      let ffTail = '';
      p.stderr.on('data', (d) => { ffTail = (ffTail + d.toString()).slice(-600); });
      p.on('close', (code) => {
        if (ff.proc !== p) return; // убит при пересоздании (обрезка) — игнорируем
        if (!done) console.log(`[cap ${roomId.slice(0,8)}] ffmpeg exited ${code}: ${ffTail.replace(/\n/g, ' ').slice(-300)}`);
        STREAMS.delete(roomId); cleanup();
      });
      return p;
    };
    // Пересоздать ffmpeg с новой обрезкой (хост выбрал область плеера) или без неё.
    const restartFfmpeg = async (crop) => {
      ff.crop = crop;
      const old = ff.proc; ff.proc = null;
      if (old) { try { old.kill('SIGKILL'); } catch { /* */ } }
      await delay(400);
      try { for (const f of fs.readdirSync(roomDir)) fs.unlinkSync(path.join(roomDir, f)); } catch { /* */ }
      ff.proc = buildFfmpeg(crop);
    };
    ff.proc = buildFfmpeg(null);
    console.log(`[cap ${roomId.slice(0,8)}] ffmpeg started, waiting for first segment…`);

    // Готово, когда появился первый сегмент. Сохраняем page/browser для управления хостом.
    const seg0 = path.join(roomDir, 'seg_00000.ts');
    const poll = setInterval(() => {
      if (done) { clearInterval(poll); return; }
      if (fs.existsSync(seg0)) {
        done = true; clearInterval(poll);
        STREAMS.set(roomId, { type: 'capture', startedAt: Date.now(), pageUrl, slot, page, browser, display, w: CAP_W, h: CAP_H,
          restartFfmpeg, streamUrl: `/hls/${roomId}/playlist.m3u8`, process: { kill: cleanup } });
        console.log(`[${roomId}] CAPTURE LIVE (slot ${slot})`);
        resolve({ roomId, streamUrl: `/hls/${roomId}/playlist.m3u8`, startedAt: Date.now(), type: 'capture' });
      }
    }, 500);
    setTimeout(() => { if (!done) { clearInterval(poll); cleanup(); reject(new Error('рендер не успел стартовать (таймаут)')); } }, 35000);
  } catch (e) {
    cleanup();
    reject(e);
  }
}

// ── yt-dlp (ТИР 2: YouTube/VK/Rutube/… — прямой поток, без рендера) ──
function extractStream(pageUrl) {
  return new Promise((resolve, reject) => {
    const proc = spawn('/usr/local/bin/yt-dlp', [
      '-4','-f',YTDLP_FORMAT,'--no-playlist','--no-warnings','--socket-timeout','15',
      '--print','%{vcodec}s %{acodec}s','-g',
      '--user-agent','Mozilla/5.0 (Windows NT 10.0; Win64; x64)', pageUrl,
    ], { timeout: 45000, stdio: ['ignore','pipe','pipe'] });
    let out='',err='';
    proc.stdout.on('data',d=>{out+=d.toString();});
    proc.stderr.on('data',d=>{err+=d.toString();});
    const t=setTimeout(()=>proc.kill('SIGKILL'),43000);
    proc.on('close',()=>{
      clearTimeout(t);
      const lines=out.trim().split('\n').map(l=>l.trim()).filter(Boolean);
      const urls=lines.filter(l=>l.startsWith('http'));
      const meta=lines.find(l=>!l.startsWith('http'))||'';
      const [vc='',ac='']=meta.split(/\s+/);
      if(urls.length>=1){ console.log(`[yt-dlp] ${urls.length} URL(s) v=${vc} a=${ac}`); resolve({urls,vcodec:vc,acodec:ac}); }
      else reject(new Error(`yt-dlp: ${err.slice(-200)}`));
    });
    proc.on('error',e=>{clearTimeout(t);reject(e);});
  });
}

// ── Общая логика запуска HLS/proxy после извлечения URL (yt-dlp путь) ──
function startStreamFromUrls(roomId, pageUrl, { urls, vcodec, acodec }, resolve, reject, roomDir) {
  fs.mkdirSync(roomDir, { recursive: true });
  for (const f of fs.readdirSync(roomDir)) try { fs.unlinkSync(path.join(roomDir, f)); } catch {}

  if (urls.length >= 2) {
    const playlistPath = path.join(roomDir, 'playlist.m3u8');
    const vCopy = /^(avc1|h264)/i.test(vcodec);
    const aCopy = /^(mp4a|aac)/i.test(acodec);
    console.log(`[${roomId}] HLS v=${vcodec||'?'}(${vCopy?'copy':'x264'}) a=${acodec||'?'}(${aCopy?'copy':'aac'})`);
    const vArgs = vCopy ? ['-c:v','copy'] : ['-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-crf','23','-threads',String(FFMPEG_THREADS)];
    const aArgs = aCopy ? ['-c:a','copy'] : ['-c:a','aac','-b:a','160k'];
    const ffmpeg = spawn('ffmpeg', [
      '-user_agent','Mozilla/5.0','-i',urls[0],'-i',urls[1],...vArgs,...aArgs,
      '-f','hls','-hls_time','4','-hls_list_size','15','-hls_flags','delete_segments+append_list',
      '-hls_segment_filename',path.join(roomDir,'seg_%05d.ts'),playlistPath,
    ],{stdio:['ignore','pipe','pipe']});
    let started=false;
    ffmpeg.stderr.on('data',d=>{
      if(!started&&d.toString().includes('segment')){ started=true;
        STREAMS.set(roomId,{process:{kill:()=>ffmpeg.kill()},startedAt:Date.now(),pageUrl,type:'hls',streamUrl:`/hls/${roomId}/playlist.m3u8`});
        console.log(`[${roomId}] HLS LIVE`);
        resolve({roomId,streamUrl:`/hls/${roomId}/playlist.m3u8`,startedAt:Date.now(),type:'hls'});
      }
    });
    ffmpeg.on('close',code=>{console.log(`[${roomId}] exit ${code}`);STREAMS.delete(roomId);
      setTimeout(()=>{try{for(const f of fs.readdirSync(roomDir))fs.unlinkSync(path.join(roomDir,f));fs.rmdirSync(roomDir);}catch{}},60000);});
    setTimeout(()=>{if(!started){ffmpeg.kill();reject(new Error('HLS timeout'));}},30000);
  } else {
    registerProxy(roomId, pageUrl, urls[0]);
    console.log(`[${roomId}] Proxy`);
    resolve({roomId,streamUrl:`/api/stream/proxy/${roomId}`,startedAt:Date.now(),type:'proxy'});
  }
}

// ── Proxy ──
function registerProxy(roomId, pageUrl, directUrl) {
  STREAMS.set(roomId, { pageUrl, directUrl, startedAt: Date.now(), type: 'proxy', streamUrl: `/api/stream/proxy/${roomId}` });
  setTimeout(() => { if (STREAMS.get(roomId)?.type === 'proxy') STREAMS.delete(roomId); }, PROXY_TTL_MS);
}

function handleProxy(req, res, roomId) {
  const s = STREAMS.get(roomId);
  if (!s?.directUrl) { res.writeHead(404); res.end(); return; }
  const p = url.parse(s.directUrl);
  (p.protocol==='https:'?https:http).request(s.directUrl,{headers:{'User-Agent':'Mozilla/5.0'}},pr=>{
    const h = {...pr.headers}; h['Access-Control-Allow-Origin']='*';
    res.writeHead(pr.statusCode||200,h); pr.pipe(res);
  }).on('error',e=>{if(!res.headersSent){res.writeHead(502);res.end(e.message);}}).end();
}

// ── Main: выбор тира ──
// mode==='page' → ПРИНУДИТЕЛЬНО рендер-захват страницы (хост хочет управлять
// плеером/озвучкой как в браузере), минуя yt-dlp (который отдаёт «голое» видео).
function startStream(roomId, pageUrl, mode) {
  if (!isValidRoom(roomId)) return Promise.reject(new Error('invalid roomId'));
  if (STREAMS.has(roomId)) stopStream(roomId);
  if (STREAMS.size >= MAX_STREAMS) return Promise.reject(new Error('server busy'));
  const roomDir = path.join(HLS_DIR, roomId);
  return new Promise(async (resolve, reject) => {
    if (mode === 'page') {
      console.log(`[${roomId}] режим «страница» → рендер-захват`);
      return captureWithBrowser(roomId, pageUrl, resolve, reject, roomDir);
    }
    // Тир 1: прямая ссылка на медиа → proxy.
    const isDirect = /\.(mp4|m3u8|webm|mkv)(\?|$)/i.test(pageUrl);
    if (isDirect) { registerProxy(roomId, pageUrl, pageUrl); return resolve({roomId,streamUrl:`/api/stream/proxy/${roomId}`,startedAt:Date.now(),type:'proxy'}); }
    try {
      // Тир 2: yt-dlp (YouTube/VK/Rutube/тысячи сайтов) — лёгкий прямой поток.
      const data = await extractStream(pageUrl);
      return startStreamFromUrls(roomId, pageUrl, data, resolve, reject, roomDir);
    } catch (ytErr) {
      // Тир 3: рендер-захват — сервер сам открывает сайт и транслирует картинку.
      console.log(`[${roomId}] yt-dlp не смог (${ytErr.message.slice(0,60)}), рендер-захват…`);
      return captureWithBrowser(roomId, pageUrl, resolve, reject, roomDir);
    }
  });
}

function stopStream(roomId) {
  const s = STREAMS.get(roomId);
  if (s?.process?.kill) s.process.kill();
  return STREAMS.delete(roomId);
}

// ── Управление рендер-захватом ХОЗЯИНОМ. Ввод инжектим на уровне X11 через
//    xdotool прямо в Xvfb-дисплей (а не через CDP — он подвисает из-за адблокера).
//    Плюс это «настоящий» жест → работают fullscreen/autoplay-со-звуком. ──
const KEYMAP = { ' ': 'space', Spacebar: 'space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Return', Escape: 'Escape', Backspace: 'BackSpace', PageDown: 'Next', PageUp: 'Prior', Home: 'Home', End: 'End', Tab: 'Tab', Delete: 'Delete' };
async function controlStream(roomId, msg) {
  const s = STREAMS.get(roomId);
  if (!s || s.type !== 'capture' || !s.display) return;
  const w = s.w || CAP_W, h = s.h || CAP_H;
  const env = { ...process.env, DISPLAY: s.display };
  const X = async (args) => { const r = await run('xdotool', args, env); if (r.e) console.log(`[ctl ${roomId.slice(0,8)}] xdotool ERR: ${r.e.message} | ${(r.err || '').slice(0, 140)}`); return r; };
  const x = String(Math.max(1, Math.min(w - 1, Math.round((msg.x || 0) * w))));
  const y = String(Math.max(1, Math.min(h - 1, Math.round((msg.y || 0) * h))));
  try {
    switch (msg.action) {
      case 'click':    await X(['mousemove', '--sync', x, y, 'click', '1']); break;
      case 'dblclick': await X(['mousemove', '--sync', x, y, 'click', '--repeat', '2', '--delay', '120', '1']); break;
      case 'move':     await X(['mousemove', x, y]); break;
      case 'scroll': {
        // САМЫЙ надёжный скролл — прямо в странице через JS (scrollBy): не зависит от
        // фокуса и работает на любом сайте (колесо xdotool игнорят многие сайты, а
        // клавиши требуют фокус). evaluate работает (в отличие от mouse, который висел).
        const dy = msg.dy || 0, down = dy >= 0;
        let ok = false;
        if (s.page) {
          try {
            await Promise.race([
              s.page.evaluate((d) => { (document.scrollingElement || document.documentElement || document.body).scrollBy(0, d); }, dy),
              new Promise((_, rej) => setTimeout(() => rej(new Error('to')), 2500)),
            ]);
            ok = true;
          } catch { /* CDP недоступен → клавиатура */ }
        }
        if (!ok) {
          if (Math.abs(dy) >= 600) await X(['key', down ? 'Next' : 'Prior']);
          else { const n = Math.min(12, Math.max(1, Math.round(Math.abs(dy) / 60))); await X(['key', '--repeat', String(n), '--delay', '15', down ? 'Down' : 'Up']); }
        }
        break;
      }
      case 'key':      if (msg.text) await X(['type', '--delay', '40', String(msg.text).slice(0, 200)]); else if (msg.key) await X(['key', KEYMAP[msg.key] || msg.key]); break;
      case 'fitVideo': await X(['key', 'f']); break;   // у большинства плееров f = на весь экран
      case 'back':     await X(['key', 'alt+Left']); break;
      case 'reload':   await X(['key', 'F5']); break;
      // Обрезка трансляции до выбранной области (плеера) и обратно.
      case 'crop':     if (s.restartFfmpeg && (msg.w || 0) > 0.05 && (msg.h || 0) > 0.05) await s.restartFfmpeg({ x: msg.x || 0, y: msg.y || 0, w: msg.w, h: msg.h }); break;
      case 'uncrop':   if (s.restartFfmpeg) await s.restartFfmpeg(null); break;
    }
  } catch (e) { console.log(`[ctl ${roomId.slice(0,8)}] ERR ${e.message}`); }
}

function getStreams() {
  // streamUrl/type обязательны: гость берёт ТОЧНЫЙ источник (HLS или proxy),
  // а не угадывает /hls/... — иначе proxy-стримы (YouTube progressive/MP4) у него 404.
  return [...STREAMS.entries()].map(([roomId, s]) => ({ roomId, url: s.pageUrl, streamUrl: s.streamUrl, type: s.type || 'hls', startedAt: s.startedAt }));
}

export { startStream, stopStream, getStreams, handleProxy, controlStream };
