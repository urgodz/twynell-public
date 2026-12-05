import pino from 'pino';
import { isProd } from './config.js';

export const logger = pino({
  level: isProd ? 'info' : 'debug',
  // В проде — структурированный JSON (для агрегаторов логов).
  transport: isProd ? undefined : { target: 'pino-pretty', options: { colorize: true } },
  redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
});
