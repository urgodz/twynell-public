import { Client } from 'minio';
import { config } from '../config.js';
import { logger } from '../logger.js';

/**
 * MinIO хранит ТОЛЬКО шифротекст фото (AES-GCM, зашифровано на клиенте).
 * Бакет приватный; объекты отдаются клиенту через сервер по короткоживущей
 * presigned-ссылке либо стримом с проверкой принадлежности к паре.
 */
export const minio = new Client({
  endPoint: config.MINIO_ENDPOINT,
  port: config.MINIO_PORT,
  useSSL: config.MINIO_USE_SSL,
  accessKey: config.MINIO_ROOT_USER,
  secretKey: config.MINIO_ROOT_PASSWORD,
});

export async function ensureBucket(): Promise<void> {
  const exists = await minio.bucketExists(config.MINIO_BUCKET).catch(() => false);
  if (!exists) {
    await minio.makeBucket(config.MINIO_BUCKET);
    logger.info({ bucket: config.MINIO_BUCKET }, 'created MinIO bucket');
  }
}

export async function putEncryptedObject(
  key: string,
  data: Buffer,
  contentType: string,
): Promise<void> {
  await minio.putObject(config.MINIO_BUCKET, key, data, data.length, {
    'Content-Type': contentType,
  });
}

export async function getObjectStream(key: string) {
  return minio.getObject(config.MINIO_BUCKET, key);
}

export async function removeObject(key: string): Promise<void> {
  await minio.removeObject(config.MINIO_BUCKET, key);
}
