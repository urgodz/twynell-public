-- ─────────────────────────────────────────────────────────────────────────────
-- Twynell — схема БД. Выполняется автоматически при первом старте PostgreSQL.
--
-- Принцип нулевого доверия к серверу: фото и сообщения хранятся ТОЛЬКО как
-- шифротекст (ciphertext). Ключи шифрования выводятся на клиенте из пароля
-- пользователя (PBKDF2) и на сервер НЕ попадают. Сервер не способен прочитать
-- содержимое — он лишь хранит и ретранслирует зашифрованные блобы.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;    -- регистронезависимый email

-- Пара (комната). roomId == couples.id.
CREATE TABLE IF NOT EXISTS couples (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_code             TEXT UNIQUE NOT NULL,
  relationship_start_date DATE,
  -- Соль для PBKDF2: общий E2EE-ключ пары выводится на клиенте из ОБЩЕЙ
  -- кодовой фразы пары + этой соли. Соль несекретна; сам ключ на сервер не
  -- попадает. Оба партнёра вводят одну фразу → получают один и тот же ключ.
  kdf_salt                TEXT NOT NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         CITEXT UNIQUE NOT NULL,  -- регистронезависимая уникальность
  password_hash TEXT NOT NULL,           -- argon2id
  display_name  TEXT NOT NULL,
  couple_id     UUID REFERENCES couples(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Текущее настроение (одна запись на пользователя).
CREATE TABLE IF NOT EXISTS moods (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  label      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Фото альбома пары. Сервер хранит ТОЛЬКО ссылку на шифротекст в MinIO + IV.
CREATE TABLE IF NOT EXISTS photos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id      UUID NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  uploader_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key     TEXT NOT NULL,          -- ключ объекта в MinIO (шифротекст)
  iv             TEXT NOT NULL,          -- base64 nonce для AES-GCM
  caption_cipher TEXT,                   -- зашифрованная подпись (опционально)
  content_type   TEXT NOT NULL DEFAULT 'application/octet-stream',
  byte_size      BIGINT NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photos_couple ON photos(couple_id, created_at DESC);

-- Сообщения мессенджера. Сервер хранит ТОЛЬКО шифротекст (E2EE).
CREATE TABLE IF NOT EXISTS messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id   UUID NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  sender_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ciphertext  TEXT NOT NULL,             -- base64(AES-GCM)
  iv          TEXT NOT NULL,             -- base64 nonce
  kind        TEXT NOT NULL DEFAULT 'text', -- text | image
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_couple ON messages(couple_id, created_at DESC);

-- Refresh-токены: храним только HMAC-хэш, поддерживаем ротацию и отзыв.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);

-- Push-токены устройств (FCM/APNS).
CREATE TABLE IF NOT EXISTS device_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,
  platform   TEXT NOT NULL DEFAULT 'android',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Друзья и приватные комнаты совместного просмотра (P2P-mesh).
-- Доступ в комнату = дружба + код + подтверждение хоста (3 рубежа).
-- ─────────────────────────────────────────────────────────────────────────────

-- Дружба. Хранится один направленный запрос; принятие меняет status.
CREATE TABLE IF NOT EXISTS friendships (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending', -- pending | accepted
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id),
  UNIQUE (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships(requester_id, status);

-- Личная комната просмотра пользователя (одна на хоста). Код 4–6 цифр хранится
-- ТОЛЬКО хэшем (argon2id) — низкая энтропия кода компенсируется тем, что войти
-- может лишь друг хоста И только после ручного подтверждения.
CREATE TABLE IF NOT EXISTS rooms (
  owner_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash    TEXT NOT NULL,
  allow_direct BOOLEAN NOT NULL DEFAULT false,  -- разрешить прямой P2P (раскрывает IP)
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
