// Минимальный статический сервер для отдачи собранного веб-приложения внутри
// Electron. Слушает 127.0.0.1 на случайном порту → http://localhost — это
// secure context, поэтому работают Web Crypto (E2EE) и BrowserRouter.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

// ВАЖНО: фиксированный порт → стабильный origin (http://127.0.0.1:41789).
// localStorage/sessionStorage привязаны к origin; со случайным портом (listen(0))
// они обнулялись при КАЖДОМ запуске — поэтому «запомнить меня» в приложении не
// работало (сессия не переживала перезапуск). Фикс-порт это чинит.
const FIXED_PORT = 41789;

function startServer(rootDir) {
  const root = path.resolve(rootDir); // нормализуем сепараторы один раз
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        let filePath = path.resolve(root, '.' + urlPath);
        // защита от выхода за пределы каталога (сравниваем нормализованные пути)
        if (filePath !== root && !filePath.startsWith(root + path.sep)) {
          res.writeHead(403); return res.end();
        }
        if (urlPath === '/' || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(root, 'index.html'); // SPA-fallback
        }
        const ext = path.extname(filePath).toLowerCase();
        fs.readFile(filePath, (err, data) => {
          if (err) { res.writeHead(404); return res.end('Not found'); }
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
          res.end(data);
        });
      } catch {
        res.writeHead(500); res.end('error');
      }
    });
    const onListen = () => { const { port } = server.address(); resolve({ port, server }); };
    // Сначала пробуем фиксированный порт; если занят (вторая копия и т.п.) —
    // случайный, чтобы приложение всё равно запустилось.
    server.once('error', () => { try { server.listen(0, '127.0.0.1', onListen); } catch { /* */ } });
    server.listen(FIXED_PORT, '127.0.0.1', onListen);
  });
}

module.exports = { startServer };
