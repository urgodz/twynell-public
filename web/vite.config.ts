import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// HTTPS в dev обязателен: getUserMedia/captureStream и Secure Context требуют TLS.
// Сертификаты берём из общего ./certs (см. scripts/gen-certs.sh).
import fs from 'node:fs';
import path from 'node:path';

const certDir = path.resolve(__dirname, '../certs');
const httpsOpts = fs.existsSync(path.join(certDir, 'server.key'))
  ? {
      key: fs.readFileSync(path.join(certDir, 'server.key')),
      cert: fs.readFileSync(path.join(certDir, 'server.crt')),
    }
  : undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    https: httpsOpts,
    port: 5173,
    host: true,
  },
  build: {
    // Отдельная точка входа для изолированного RTC-iframe.
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        rtc: path.resolve(__dirname, 'rtc.html'),
      },
    },
  },
});
