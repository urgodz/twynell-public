/**
 * Клиентское шифрование (E2EE) на Web Crypto API.
 *
 * Модель ключей:
 *   - У пары есть ОБЩАЯ кодовая фраза (вводят оба партнёра, на сервер не уходит).
 *   - kdfSalt пары хранится на сервере (несекретна).
 *   - coupleKey = PBKDF2(passphrase, kdfSalt) → AES-256-GCM.
 *   - Этим ключом шифруются фото и сообщения ПЕРЕД отправкой. Сервер видит
 *     только шифротекст и не способен его прочитать.
 *
 * AES-GCM сам по себе аутентифицирует данные (тег целостности) — защита от
 * подмены шифротекста на сервере.
 */

const PBKDF2_ITERATIONS = 210_000; // OWASP-рекомендация для PBKDF2-HMAC-SHA256

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Возвращаем массив, гарантированно подложенный ArrayBuffer (не SharedArrayBuffer),
// чтобы он подходил под BufferSource в типах WebCrypto (TS 5.7+).
export function b64decode(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Выводит общий ключ пары из кодовой фразы и соли (base64). */
export async function deriveCoupleKey(passphrase: string, saltB64: string): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: b64decode(saltB64),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface Encrypted {
  iv: string;          // base64
  ciphertext: Uint8Array<ArrayBuffer>;
}

export async function encryptBytes(key: CryptoKey, data: ArrayBuffer | Uint8Array): Promise<Encrypted> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit nonce для GCM
  const buf = new Uint8Array(data as ArrayBuffer); // нормализуем в ArrayBuffer-view
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf);
  return { iv: b64encode(iv), ciphertext: new Uint8Array(ct) };
}

export async function decryptBytes(key: CryptoKey, ivB64: string, ciphertext: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  const iv = b64decode(ivB64);
  const buf = new Uint8Array(ciphertext as ArrayBuffer);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, buf);
}

export async function encryptText(key: CryptoKey, text: string): Promise<{ iv: string; ciphertext: string }> {
  const { iv, ciphertext } = await encryptBytes(key, enc.encode(text));
  return { iv, ciphertext: b64encode(ciphertext) };
}

export async function decryptText(key: CryptoKey, ivB64: string, ciphertextB64: string): Promise<string> {
  const plain = await decryptBytes(key, ivB64, b64decode(ciphertextB64));
  return dec.decode(plain);
}
