import Constants from 'expo-constants';

// Базовый URL берётся из app.json → expo.extra.apiBase (можно переопределить в EAS).
export const API_BASE: string =
  (Constants.expoConfig?.extra as { apiBase?: string } | undefined)?.apiBase ?? 'https://example.com';
export const WS_BASE = API_BASE.replace(/^http/, 'ws');
