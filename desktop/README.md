# 2Date — настольное приложение (Electron)

Кроссплатформенная обёртка веб-приложения `web/`. Один код → Windows, macOS, Linux.

## Архитектура
- `main.js` — главный процесс: создаёт окно с безопасными настройками
  (`contextIsolation`, `sandbox`, без `nodeIntegration`), поднимает локальный
  статический сервер и грузит его по `http://127.0.0.1:<port>`.
- `server.js` — минимальный статический сервер собранного фронтенда с SPA-fallback.
  Отдаёт по `http://localhost` → это secure context, поэтому Web Crypto (E2EE) и
  `BrowserRouter` работают как в браузере.
- `preload.js` — безопасный мост (`window.twodate`), почти пустой.
- `scripts/gen-icon.mjs` — генерирует `build/icon.ico|png` из `web/public/logo.svg`.

## Сборка установщика
```bash
npm install            # один раз (тянет Electron ~100 МБ)
npm run dist           # сборка web + иконки + NSIS-установщик → ../release/
```
Результат: `release/2Date-Setup-<version>.exe`.

### macOS / Linux (выполнять на соответствующей ОС)
```bash
npx electron-builder --mac dmg      # на macOS
npx electron-builder --linux AppImage deb   # на Linux
```

## Запуск без сборки (для разработки)
```bash
npm run dev            # собирает web и запускает Electron
```

## Подпись кода (для прод-релиза)
Без подписи Windows показывает SmartScreen. Для подписи добавьте в `package.json`:
```json
"win": { "certificateFile": "cert.pfx", "certificatePassword": "..." }
```
(лучше — через переменные окружения `CSC_LINK`/`CSC_KEY_PASSWORD`, не в репозитории).

## Известная особенность сборки на Windows
electron-builder при первой сборке распаковывает `winCodeSign`, который содержит
символические ссылки для macOS (`.dylib`). Windows без режима разработчика/админ-прав
не может их создать → ошибка. Обходы:
1. Включить **Режим разработчика** Windows (Параметры → Конфиденциальность и
   безопасность → Для разработчиков), **или**
2. предварительно распаковать архив без папки `darwin` в канонический кэш:
   ```bash
   CACHE="$LOCALAPPDATA/electron-builder/Cache/winCodeSign"
   node_modules/7zip-bin/win/x64/7za.exe x "$CACHE"/<любой>.7z \
     -o"$CACHE/winCodeSign-2.6.0" -xr'!'darwin -y
   ```
   (именно так и был собран текущий релиз).
