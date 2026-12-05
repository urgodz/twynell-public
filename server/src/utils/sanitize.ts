/**
 * Базовая санитизация строк на сервере. Это второй рубеж — основной XSS-барьер
 * даёт CSP + авто-экранирование React. Но «defense in depth»: чистим то, что
 * храним/ретранслируем (display_name, метки настроения и т.п.).
 *
 * Зашифрованный контент (сообщения, фото) сюда НЕ попадает — он непрозрачен
 * для сервера и хранится как есть (E2EE).
 */
const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
  '/': '&#x2F;',
};

export function escapeHtml(input: string): string {
  return input.replace(/[&<>"'/]/g, (c) => HTML_ENTITIES[c] ?? c);
}

/** Обрезает и экранирует короткие пользовательские строки. */
export function cleanShortText(input: unknown, maxLen = 200): string {
  if (typeof input !== 'string') return '';
  return escapeHtml(input.trim().slice(0, maxLen));
}
