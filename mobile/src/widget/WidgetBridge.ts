import { NativeModules, Platform } from 'react-native';

/**
 * Мост к нативному Android-виджету. JS отдаёт расшифрованное превью (base64),
 * нативный модуль кэширует его в файл приложения и просит AppWidgetManager
 * перерисовать виджет. Так виджет работает офлайн и не имеет доступа к ключам.
 *
 * Нативная часть: android/.../WidgetModule.kt + RomanticWidgetProvider.kt.
 */
interface RomanticWidgetNative {
  updatePhoto(base64Jpeg: string): Promise<boolean>;
}

const native: RomanticWidgetNative | undefined = NativeModules.RomanticWidget;

export async function updateWidgetPhoto(base64Jpeg: string): Promise<void> {
  if (Platform.OS !== 'android' || !native) return; // iOS-виджет — отдельно (WidgetKit)
  try {
    await native.updatePhoto(base64Jpeg);
  } catch {
    // виджет — не критичная функция; молча игнорируем сбой
  }
}
