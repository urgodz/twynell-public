# Подпись Android-приложения 2Date

## Что уже есть
Создан release-keystore (цифровая подпись) бандлом JDK из Android Studio:

- Файл: `keys/twodate-release.jks` — **gitignored, держится только локально**.
- Пароль: `keys/keystore.properties` — **gitignored**, в репозиторий и чат не попадает.
- Alias: `twodate`, RSA 4096, срок ~27 лет.
- Отпечатки сертификата (несекретны, нужны для Google Play / Firebase):
  - SHA1:  `D2:83:2D:59:14:4F:66:40:87:A6:E8:63:01:21:C1:CD:56:4D:97:C6`
  - SHA256:`43:7F:6B:C0:55:28:E3:E9:C0:0E:C9:B9:6B:4F:A4:31:FF:4B:06:2E:C0:46:7B:94:0C:83:AB:6B:F8:88:43:9C`

## 🔴 Критично
- **Сделай резервную копию `keys/twodate-release.jks` и `keystore.properties`** (например, в менеджер паролей / зашифрованный бэкап). **Потеря этого ключа = ты больше не сможешь публиковать обновления приложения** под тем же app id.
- Никогда не коммить `keys/` (уже в `.gitignore`).
- Рекомендуется включить **Play App Signing** в Google Play Console: этот ключ станет твоим *upload key*, а финальной подписью управляет Google (можно перевыпустить upload key при утере).

## Как подписывать APK/AAB (когда мобильный билд будет готов)
В `android/app/build.gradle` (после `expo prebuild`):

```gradle
def keystoreProps = new Properties()
def keystorePropsFile = rootProject.file("../../keys/keystore.properties")
if (keystorePropsFile.exists()) keystoreProps.load(new FileInputStream(keystorePropsFile))

android {
  signingConfigs {
    release {
      storeFile file(rootProject.file("../../" + keystoreProps['storeFile']))
      storePassword keystoreProps['storePassword']
      keyAlias keystoreProps['keyAlias']
      keyPassword keystoreProps['keyPassword']
    }
  }
  buildTypes { release { signingConfig signingConfigs.release } }
}
```

Сборка:
```bash
cd mobile && npx expo prebuild
cd android && ./gradlew bundleRelease   # AAB для Google Play (подписан release-ключом)
```

> Сборка рабочего APK/AAB требует: достроенного мобильного приложения (сейчас RN
> частично перенесён на Supabase/mesh) и сконфигурированного Android SDK. Ключ
> (подпись) уже готов — подключим его к сборке на этапе мобильного билда.
