# Android-виджет «2Date» — интеграция

Виджет показывает фото пары на домашнем экране, обновляется каждые ~30 минут
(WorkManager) и по триггеру из приложения после загрузки нового фото.

> Требуется **bare**-проект React Native (`expo prebuild` или `expo run:android`),
> т.к. виджет — нативный Android-код. На Expo Go виджеты не работают.

## 1. Куда положить файлы

Из каталога `android-widget/` скопируйте в нативный проект:

```
android-widget/java/app/twodate/widget/*.kt
   → mobile/android/app/src/main/java/app/twodate/widget/

android-widget/res/layout/romantic_widget.xml
   → mobile/android/app/src/main/res/layout/

android-widget/res/xml/romantic_widget_info.xml
   → mobile/android/app/src/main/res/xml/
```

Добавьте плейсхолдер-картинку `widget_placeholder.png` в
`res/drawable/` (любая заглушка 1:1).

## 2. Gradle: зависимость WorkManager

В `mobile/android/app/build.gradle` → `dependencies`:

```gradle
implementation "androidx.work:work-runtime-ktx:2.9.1"
```

## 3. Регистрация RN-моста

В `MainApplication.kt` (метод `getPackages()`):

```kotlin
import app.twodate.widget.WidgetPackage
// ...
override fun getPackages(): List<ReactPackage> =
    PackageList(this).packages.apply {
        add(WidgetPackage())
    }
```

## 4. AndroidManifest

Внутри `<application>` добавьте receiver виджета:

```xml
<receiver
    android:name="app.twodate.widget.RomanticWidgetProvider"
    android:exported="false">
    <intent-filter>
        <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
    </intent-filter>
    <meta-data
        android:name="android.appwidget.provider"
        android:resource="@xml/romantic_widget_info" />
</receiver>
```

Для deep link `twodate://album` (тап по виджету) убедитесь, что у `MainActivity`
есть intent-filter со схемой `twodate` (Expo добавляет его из `scheme` в app.json).

## 5. Как это работает

1. После загрузки фото RN вызывает `updateWidgetPhoto(base64)` (см.
   `mobile/src/widget/WidgetBridge.ts`).
2. `WidgetModule.kt` декодирует base64 и пишет JPEG в `filesDir/widget_photo.jpg`.
3. `RomanticWidgetProvider.refreshAll()` перерисовывает все экземпляры виджета.
4. `WidgetUpdateWorker` периодически (30 мин) повторно перерисовывает виджет —
   так можно реализовать ротацию случайного фото (кэшируйте несколько превью).

> Ключи шифрования виджету недоступны: в кэш кладётся уже расшифрованное
> приложением превью. Поэтому виджет работает офлайн и не ослабляет E2EE.

## iOS (на потом)
Виджет iOS делается отдельно через **WidgetKit** (SwiftUI `TimelineProvider`),
читая превью из общей App Group. Не входит в MVP — см. корневой README.
