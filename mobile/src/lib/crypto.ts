/**
 * E2EE-крипто для React Native.
 *
 * В RN нет встроенного window.crypto.subtle, поэтому используем нативный движок
 * react-native-quick-crypto (OpenSSL-бэкенд) с WebCrypto-совместимым API. Логика
 * идентична веб-версии: PBKDF2 → AES-256-GCM. Шифротекст совместим между веб и
 * мобильным — пара может переписываться с разных платформ.
 *
 * Установка: см. mobile/README.md (нужен config-plugin + pod install/gradle).
 */
import QuickCrypto from 'react-native-quick-crypto';
import { Buffer } from 'buffer';

const subtle: SubtleCrypto = (QuickCrypto as any).webcrypto.subtle;
const getRandomValues = (arr: Uint8Array) => (QuickCrypto as any).webcrypto.getRandomValues(arr);

const PBKDF2_ITERATIONS = 210_000;

export const b64encode = (buf: ArrayBuffer | Uint8Array) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64');
export const b64decode = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));

export async function deriveCoupleKey(passphrase: string, saltB64: string): Promise<CryptoKey> {
  const baseKey = await subtle.importKey('raw', Buffer.from(passphrase, 'utf8'), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: b64decode(saltB64), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytes(key: CryptoKey, data: Uint8Array) {
  const iv = getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return { iv: b64encode(iv), ciphertext: new Uint8Array(ct) };
}

export async function decryptBytes(key: CryptoKey, ivB64: string, ciphertext: Uint8Array): Promise<ArrayBuffer> {
  return subtle.decrypt({ name: 'AES-GCM', iv: b64decode(ivB64) }, key, ciphertext);
}

export async function encryptText(key: CryptoKey, text: string) {
  const { iv, ciphertext } = await encryptBytes(key, new Uint8Array(Buffer.from(text, 'utf8')));
  return { iv, ciphertext: b64encode(ciphertext) };
}

export async function decryptText(key: CryptoKey, ivB64: string, ctB64: string): Promise<string> {
  const plain = await decryptBytes(key, ivB64, b64decode(ctB64));
  return Buffer.from(new Uint8Array(plain)).toString('utf8');
}
