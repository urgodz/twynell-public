import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/**
 * Регистрация push-уведомлений.
 *   - Android: FCM (через expo-notifications / EAS).
 *   - iOS: APNS.
 * Полученный токен отправляем на сервер; партнёрские события (новое сообщение,
 * новое фото) триггерят push через FCM/APNS на бэкенде.
 */
export async function registerForPush(): Promise<void> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  let status = existing;
  if (existing !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  const token = (await Notifications.getDevicePushTokenAsync()).data;
  await api('/api/devices', { method: 'POST', body: JSON.stringify({ token, platform: Platform.OS }) })
    .catch(() => undefined); // эндпоинт регистрации устройств добавьте по аналогии
}
