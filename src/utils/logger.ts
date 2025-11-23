import pino from 'pino';
import { config } from '../config/index.js';

const transport = process.env.NODE_ENV !== 'production'
  ? { target: 'pino-pretty', options: { translateTime: 'SYS:standard', colorize: true } }
  : undefined;

export const logger = pino({ level: config.logLevel, transport });
