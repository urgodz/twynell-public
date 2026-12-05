# 2Date — мобильное приложение (React Native + Expo)

Экраны: трекер отношений + настроение (Главная), совместный просмотр (зритель),
зашифрованный альбом, E2EE-мессенджер. Виджет — см. `../android-widget/README.md`.

## Установка

```bash
cd mobile
npm install
# нативные модули (WebRTC, quick-crypto, виджет) требуют bare-сборки:
npx expo prebuild
npx expo run:android        # запуск на устройстве/эмуляторе
```

> Expo Go **не подойдёт**: `react-native-webrtc`, `react-native-quick-crypto`
> и нативный виджет требуют сборки dev-client / bare.

## Важные нюансы

### Крипто (E2EE)
RN не имеет `crypto.subtle`. Используется `react-native-quick-crypto` (OpenSSL).
В `App.tsx` импорт `'react-native-quick-crypto'` регистрирует движок. Шифротекст
байт-в-байт совместим с веб-клиентом (PBKDF2-SHA256 210k + AES-256-GCM), поэтому
пара может переписываться/смотреть фото с разных платформ.

### WebRTC + relay-by-default (P2P-mesh)
`WatchScreen` — гость mesh-комнаты: получает offer хоста и поднимает
`RTCPeerConnection` с `iceConfig` от сервера (по умолчанию `iceTransportPolicy:'relay'`
+ только TURN) → **реальный IP устройства скрыт за релеем**. `registerGlobals()`
из `react-native-webrtc` обязателен. Доступ к комнате: друг хоста + код +
подтверждение хоста (как в вебе).

> Управление друзьями и хостинг файла с телефона пока делаются из веб/десктоп-клиента
> (RN-экран друзей и захват локального файла — в roadmap). Этот экран — только зритель.

### Самоподписанный сертификат (dev)
Android по умолчанию не доверяет самоподписанным сертам. Для разработки:
1. Установите `certs/ca.crt` на устройство (Настройки → Безопасность → Сертификаты).
2. Добавьте `android/app/src/main/res/xml/network_security_config.xml`:
   ```xml
   <network-security-config>
     <debug-overrides>
       <trust-anchors><certificates src="user"/></trust-anchors>
     </debug-overrides>
   </network-security-config>
   ```
   и пропишите в манифесте `android:networkSecurityConfig="@xml/network_security_config"`.
В **проде** используйте валидный сертификат (Let's Encrypt) — никаких обходов.

### Push (FCM/APNS)
`src/lib/push.ts` запрашивает разрешение и шлёт device-токен на сервер
(`POST /api/devices` — добавьте эндпоинт по аналогии с остальными). Бэкенд
триггерит push партнёру при новом сообщении/фото через FCM (Android) и APNS (iOS).
Для Android положите `google-services.json`, для iOS — настройте APNS-ключ в EAS.

## Сборка и публикация
См. корневой `README.md`, раздел «Публикация». Кратко:
```bash
eas build --platform android --profile production   # AAB для Google Play
eas submit --platform android
```
