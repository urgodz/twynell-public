#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Генерация самоподписанных TLS-сертификатов для локальной разработки.
# Создаёт ./certs/{server.crt, server.key, dhparam.pem} + локальный CA.
#
# Для ПРОДА используйте Let's Encrypt (certbot) — НЕ самоподписанные.
#
# Использование:
#   ./scripts/gen-certs.sh                 # CN=2date.local
#   ./scripts/gen-certs.sh app.example.com # свой домен
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

DOMAIN="${1:-example.com}"
CERT_DIR="$(cd "$(dirname "$0")/.." && pwd)/certs"
mkdir -p "$CERT_DIR"
cd "$CERT_DIR"

echo "==> Генерируем локальный CA"
openssl genrsa -out ca.key 4096
openssl req -x509 -new -nodes -key ca.key -sha256 -days 825 \
  -subj "/C=US/O=Twynell Dev CA/CN=Twynell Local Root CA" -out ca.crt

echo "==> Генерируем ключ и CSR сервера для домена: $DOMAIN"
openssl genrsa -out server.key 2048
openssl req -new -key server.key -subj "/CN=${DOMAIN}" -out server.csr

cat > server.ext <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
DNS.1 = ${DOMAIN}
DNS.2 = localhost
IP.1  = 127.0.0.1
EOF

echo "==> Подписываем сертификат сервера нашим CA"
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days 825 -sha256 -extfile server.ext

echo "==> Генерируем DH-параметры (для CoTURN TLS, ~30 сек)"
openssl dhparam -out dhparam.pem 2048

rm -f server.csr server.ext ca.srl
chmod 600 server.key ca.key

cat <<MSG

✅ Готово. Файлы в: ${CERT_DIR}
   server.crt / server.key  — для бэкенда и CoTURN
   ca.crt                   — корневой CA (установите на устройства)

📱 Чтобы устройства доверяли самоподписанному серту:
   Android: Настройки → Безопасность → Установить сертификат → ca.crt
            + в RN/Expo dev добавьте network_security_config (см. mobile/README).
   iOS:     отправьте ca.crt на устройство → Настройки → Профиль → Установить
            → Настройки → Основные → Об устройстве → Доверие сертификатам → включить.
MSG
