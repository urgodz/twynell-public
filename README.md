# Twynell 💞 — безопасная платформа для пар

Совместный просмотр видео (P2P-mesh), трекер отношений, зашифрованный альбом,
виджет, смайлики настроения и E2EE-мессенджер. Безопасность реализована **кодом**,
а не декларативно: relay-by-default WebRTC (IP скрыт через TURN), трёхрубежный
доступ в комнату (друзья + код + подтверждение хоста), изоляция WebRTC в
sandbox-iframe, проверка Origin, JWT-ротация, rate limiting, CSP, E2EE.

> **Только приватные комнаты.** Публичных комнат нет. Войти к хосту можно только
> будучи у него в друзьях, зная код комнаты (4–6 цифр) И получив его личное
> подтверждение входа — три независимых рубежа.

---

## ⚠️ Честно о зрелости проекта

Это **прочный, безопасный фундамент и работающий MVP**, а не готовый к релизу,
прошедший аудит продукт. По разделам:

| Слой | Состояние |
|------|-----------|
| Бэкенд (Express + WSS mesh-сигналинг, безопасность, БД, хранилище) | **Рабочий**, запускается в Docker |
| relay-default WebRTC, iframe-изоляция, Origin/JWT/rate-limit/CSP, E2EE-крипто | **Реализованы в коде** |
| Контроль доступа: друзья + код комнаты + подтверждение хоста | **Реализован** (бэкенд + веб) |
| Веб-клиент (все экраны + P2P-mesh хост/гость, друзья) | **Рабочий**, проходит сборку |
| Мобильный (RN): auth, трекер, альбом, чат, **mesh-зритель** просмотра | Код приведён к mesh; не проверен в рантайме здесь. **Хост с телефона + экран друзей** — TODO |
| Android-виджет | Нативный код готов, требует bare-сборки и ручной интеграции |
| iOS-виджет (WidgetKit) | Не входит в MVP (по согласованию) |
| Push (FCM/APNS) | Каркас клиента есть; серверная отправка — TODO-хук |

Перед публикацией обязательны: внешний security-аудит, нагрузочное тестирование,
юридическая проверка (хранение персональных данных), и доведение TODO.

---

## 1. Архитектура

```
                         ┌─────────────────────────────────────────────┐
                         │                 КЛИЕНТЫ                       │
                         │                                               │
   Веб (React+TS)        │   Мобайл (React Native + Expo)                │
   ┌───────────────┐     │   ┌───────────────┐   ┌──────────────────┐   │
   │  Приложение   │     │   │   Экраны RN   │   │ Android-виджет   │   │
   │  (Home/Album/ │     │   │ (webrtc/E2EE) │   │ (нативный Kotlin)│   │
   │   Chat/Watch) │     │   └───────┬───────┘   └────────▲─────────┘   │
   │   ┌─────────┐ │     │           │  updateWidgetPhoto │             │
   │   │sandbox  │ │     └───────────┼────────────────────┼─────────────┘
   │   │ iframe  │ │                 │                    │
   │   │ (RTC)   │ │   E2EE (AES-GCM), токены, WSS, REST  │
   │   └────┬────┘ │                 │
   └────────┼──────┘                 │
            │  HTTPS / WSS (TLS)      │
            ▼                         ▼
   ┌──────────────────────────────────────────────────────────────────┐
   │                    BACKEND (Node 20, single TLS-порт)              │
   │                                                                    │
   │  helmet/CSP → CORS(allow-list) → rate-limit → JWT                  │
   │  ┌──────────────┐   ┌──────────────────────────────────────────┐  │
   │  │ REST /api/*  │   │ WSS mesh-сигналинг (Origin+JWT на upgrade)│  │
   │  │ auth, photos,│   │ openRoom · requestJoin · approve/denyJoin │  │
   │  │ mood, turn,  │   │ signal(offer/answer/ICE) · sync · chat    │  │
   │  │ messages,    │   │ 3 рубежа: друзья + код + подтверждение    │  │
   │  │ friends,rooms│   └───────────────────────────────────────────┘  │
   │  └──────┬───────┘     сервер = ТОЛЬКО сигналинг, медиа мимо него    │
   └─────────┼──────────────────────────────────────────────────────────┘
             │                          ▲ offer/answer/ICE
   ┌─────────▼─────┐  ┌──────────────┐  │   ┌─────────────────────────────┐
   │  PostgreSQL   │  │   MinIO      │  │   │  CoTURN (TURN, no STUN)      │
   │ (друзья,      │  │ (шифротекст  │  │   │  relay по умолчанию:         │
   │  комнаты+код, │  │  фото)       │  │   │  IP хоста скрыт за релеем    │
   │  шифротекст)  │  └──────────────┘  │   └──────────────┬──────────────┘
   └───────────────┘                    │   медиа (DTLS/SRTP) ▼
                          ХОСТ ──mesh──► гость1, гость2 … (через TURN-relay)
```

### Ключевые архитектурные решения по безопасности

- **P2P-mesh, сервер только сигналит.** Хост — источник: проигрывает локальный
  файл (`captureStream()`) и поднимает по одному `RTCPeerConnection` на каждого
  одобренного гостя. Сервер пересылает только offer/answer/ICE — **медиа через
  него не идёт** ([signaling.ts](server/src/ws/signaling.ts), [rtc.ts](web/src/watch/rtc.ts)).
- **Relay по умолчанию = IP хоста скрыт.** Каждое соединение получает с сервера
  `iceTransportPolicy: 'relay'` и только TURN, без STUN
  ([turnCredentials.ts](server/src/security/turnCredentials.ts)) → гости видят
  адрес TURN-сервера, а не реальный IP хоста. CoTURN с `no-stun`
  ([turnserver.conf](infra/coturn/turnserver.conf)). Прямой P2P (раскрывает IP)
  — опциональный флаг комнаты `allow_direct`, по умолчанию выключен.
- **Три рубежа доступа в комнату.** (1) дружба с хостом, (2) код 4–6 цифр
  (в БД только argon2-хэш), (3) ручное подтверждение хоста каждого входа —
  даже при краже аккаунта без живого «впустить» войти нельзя
  ([signaling.ts](server/src/ws/signaling.ts) `requestJoin`/`approveJoin`,
  [services/friends.ts](server/src/services/friends.ts), [services/rooms.ts](server/src/services/rooms.ts)).
- **Изоляция WebRTC в sandbox-iframe.** Весь код доступа к файлам/PeerConnection
  живёт в `rtc.html` ([rtc.ts](web/src/watch/rtc.ts)), который грузится в
  `<iframe sandbox="allow-same-origin allow-scripts allow-forms">`
  ([WatchRoom.tsx](web/src/pages/WatchRoom.tsx)). Родитель и iframe общаются строго
  через `postMessage` с проверкой `origin`. XSS в RTC-слое ограничен песочницей.
- **E2EE.** Фото и сообщения шифруются на клиенте (AES-256-GCM, ключ из общей
  кодовой фразы пары через PBKDF2 210k) — сервер хранит только шифротекст и
  расшифровать не может ([crypto.ts](web/src/lib/crypto.ts)).

---

## 2. Развёртывание

### Локально (через Docker)

```bash
# 1) Секреты
cp .env.example .env
#    Сгенерируйте секреты:  openssl rand -hex 32   (для каждого JWT_*/TURN_*)
#    Для локали: TURN_PUBLIC_IP = IP вашего хоста в LAN (узнать: `ip addr`/`ipconfig`).
#    127.0.0.1 для медиа НЕ подойдёт — TURN должен быть доступен участникам.

# 2) TLS-сертификаты (самоподписанные)
bash scripts/gen-certs.sh example.com

# 3) Подставьте в infra/coturn/turnserver.conf:
#    external-ip = ваш IP, static-auth-secret = TURN_STATIC_AUTH_SECRET из .env

# 4) Запуск
docker compose up -d --build
docker compose logs -f server

# 5) Веб-клиент
cd web && cp .env.example .env && npm install && npm run dev
#    откройте https://localhost:5173 (примите самоподписанный серт)
```

`2date.local` пропишите в `hosts` → IP хоста, чтобы и телефон, и браузер
обращались по имени.

### Развёртывание

В этом снимке нет настроек действующего сервера. Для самостоятельного развёртывания используйте собственные адреса, переменные окружения и TLS-сертификаты.

## 3–6. Код по слоям

| Слой | Где |
|------|-----|
| Бэкенд | [`server/src`](server/src) — `index.ts`, `ws/`, `routes/`, `services/`, `security/`, `db/`, `storage/` |
| Веб-фронт | [`web/src`](web/src) — `pages/`, `components/`, `lib/`, `watch/` (изолированный RTC) |
| Мобайл (RN) | [`mobile`](mobile) — `App.tsx`, `src/screens/`, `src/lib/`, `src/widget/` |
| Виджет (Android) | [`android-widget`](android-widget) — Kotlin + ресурсы + инструкция |
| Конфиги | [`docker-compose.yml`](docker-compose.yml), [`.env.example`](.env.example), [`infra/coturn/turnserver.conf`](infra/coturn/turnserver.conf), [`scripts/`](scripts) |

Поток сигналинга (WS, mesh): хост `openRoom`; гость `requestJoin{hostUserId,code}`
→ сервер проверяет дружбу+код → `joinRequest` хосту → `approveJoin/denyJoin` →
обмен `signal`(offer/answer/ICE) напрямую между участниками; плюс ретрансляция
`syncPlay/Pause/Seek`, `chatMessage`, `moodUpdate` — см.
[signaling.ts](server/src/ws/signaling.ts).

---

## 7. Безопасность и публикация

### Где какое требование реализовано (требование → код)

| Требование | Реализация |
|------------|------------|
| Защита IP хоста (relay по умолчанию, без STUN) | [turnCredentials.ts](server/src/security/turnCredentials.ts) (`iceTransportPolicy:'relay'`, только turn:/turns:), [turnserver.conf](infra/coturn/turnserver.conf) (`no-stun`) |
| Доступ в комнату: друзья + код + подтверждение хоста | [signaling.ts](server/src/ws/signaling.ts) (`requestJoin`/`approveJoin`), [services/friends.ts](server/src/services/friends.ts) (`areFriends`), [services/rooms.ts](server/src/services/rooms.ts) (argon2-хэш кода) |
| Хост — единственный источник медиа | mesh: хост создаёт offer каждому гостю ([rtc.ts](web/src/watch/rtc.ts)); сервер ретранслирует только сигналинг |
| Изоляция WebRTC в iframe | [WatchRoom.tsx](web/src/pages/WatchRoom.tsx) (`sandbox=...`), [rtc.html](web/rtc.html) (свой CSP), [rtc.ts](web/src/watch/rtc.ts) (postMessage+origin) |
| ≤ 5 участников | [Room.ts](server/src/ws/Room.ts) `MAX_PEERS_PER_ROOM` |
| JWT access+refresh, ротация, отзыв | [jwt.ts](server/src/security/jwt.ts), [auth.ts](server/src/routes/auth.ts) |
| Проверка Origin (анти-CSWSH) | [origin.ts](server/src/security/origin.ts), upgrade-хэндлер в [signaling.ts](server/src/ws/signaling.ts) |
| CSP / XSS | [httpSecurity.ts](server/src/security/httpSecurity.ts), [index.html](web/index.html), [sanitize.ts](server/src/utils/sanitize.ts) |
| Rate limiting / анти-DDoS | [rateLimit.ts](server/src/security/rateLimit.ts), heartbeat в [signaling.ts](server/src/ws/signaling.ts), квоты в turnserver.conf |
| E2EE (AES-256-GCM, PBKDF2) | [crypto.ts](web/src/lib/crypto.ts), [mobile crypto.ts](mobile/src/lib/crypto.ts); сервер хранит только шифротекст ([init.sql](server/db/init.sql)) |
| Только HTTPS/WSS | [index.ts](server/src/index.ts) (https + HSTS), TLS у CoTURN |
| SQL-инъекции | параметризованные запросы везде ([db/index.ts](server/src/db/index.ts)) |
| Аудит зависимостей | [scripts/audit-deps.sh](scripts/audit-deps.sh) |

### Отладка TURN-сервера

```bash
# Проверить, что STUN действительно отключён (должно НЕ вернуть mapped-address):
turnutils_stunclient <TURN_PUBLIC_IP>

# Проверить relay с эфемерными кредами (получите username/credential из /api/turn/config):
turnutils_uclient -v -u <username> -w <credential> -p 3478 <TURN_PUBLIC_IP>

# В браузере: chrome://webrtc-internals — у всех ICE-кандидатов должен быть тип
# "relay". Если есть srflx/host — relay-only не работает, проверьте конфиг.
```

### fail2ban (анти-DDoS на уровне ОС)

Бэкенд логирует отклонённые upgrade (bad origin / invalid token). Пример фильтра
`/etc/fail2ban/filter.d/twodate.conf`:
```
[Definition]
failregex = .*WS upgrade rejected.*"origin":".*".*<HOST>
```
и jail с `maxretry=10, findtime=60, bantime=3600`. Дополните блокировкой по
повторным `429` от rate-limiter.

### Публикация в Google Play (Android, AAB)

```bash
# 1) Ключ подписи (хранить ВНЕ репозитория, бэкап обязателен!)
keytool -genkeypair -v -keystore twodate-release.keystore \
  -alias twodate -keyalg RSA -keysize 4096 -validity 10000

# 2) Сборка AAB (через EAS — проще, ключи в облаке EAS)
cd mobile
eas build --platform android --profile production
# либо локально (bare): cd android && ./gradlew bundleRelease

# 3) Загрузка
eas submit --platform android   # или вручную в Play Console
```
**Чек-лист модерации (камера/микрофон/WebRTC):**
- В Play Console → Data safety честно укажите сбор: email, фото (зашифрованы),
  сообщения (E2EE). Подчеркните, что фото/сообщения сервер прочитать не может.
- Privacy Policy URL обязателен.
- Объясните назначение разрешений CAMERA/RECORD_AUDIO (совместный просмотр со
  звуком/видеозвонки) — иначе бывают отказы.
- Возрастной рейтинг и согласие на UGC (загрузка фото).

### App Store (iOS, кратко — на потом)

- В Xcode/EAS укажите `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`
  (уже в [app.json](mobile/app.json)) — иначе reject по Guideline 5.1.1.
- App Privacy («nutrition label») аналогично Data safety.
- APNS-ключ (.p8) в EAS для push.
- iOS-виджет добавляется отдельной Widget Extension (WidgetKit) — вне MVP.

---

## Структура репозитория

```
2date/
├── server/          # Node 20: Express + WSS mesh-сигналинг + PostgreSQL + MinIO
├── web/             # React + TS + Vite + Tailwind (темы, логотип, RTC-iframe)
├── desktop/         # Electron-обёртка web → установщики Windows/Mac/Linux
├── mobile/          # React Native + Expo
├── android-widget/  # Нативный Kotlin-виджет + инструкция
├── infra/coturn/    # turnserver.conf (TURN-only)
├── scripts/         # gen-certs.sh, audit-deps.sh
├── release/         # Готовые установщики (см. release/README.md)
├── docker-compose.yml
└── .env.example
```

## Платформы и сборка

| Платформа | Как собрать | Статус |
|-----------|-------------|--------|
| **Web** (любой ПК/браузер) | `cd web && npm run build` | ✅ |
| **Windows** (.exe) | `cd desktop && npm run dist` → `release/` | ✅ собран |
| **macOS** (.dmg) | `cd desktop && npx electron-builder --mac` (на Mac) | 🔜 (тот же код) |
| **Linux** (AppImage) | `cd desktop && npx electron-builder --linux` | 🔜 (тот же код) |
| **Android** (.aab) | `cd mobile && eas build -p android` (нужен EAS, локально нет Android SDK) | 🔜 |
| **iOS** (.ipa) | `eas build -p ios` или Xcode на Mac (на Windows невозможно) | 🔜 |

### Темы и брендинг
Веб/десктоп: векторный логотип ([Logo.tsx](web/src/components/Logo.tsx),
[logo.svg](web/public/logo.svg)), 5 романтических тем с рантайм-переключением
([theme.tsx](web/src/lib/theme.tsx), палитры в [index.css](web/src/index.css)),
декоративные сердечки и анимации.
