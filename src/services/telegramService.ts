import axios from 'axios';
import { logger } from '../utils/logger.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

class TelegramService {
  async sendMessage(chatId: string, text: string) {
    const cfg = getRuntimeConfig();
    if (!cfg.telegram?.botToken) {
      logger.warn('Telegram bot token not set');
      return;
    }
    const url = `https://api.telegram.org/bot${cfg.telegram.botToken}/sendMessage`;
    try {
      await axios.post(url, { chat_id: chatId, text, parse_mode: 'Markdown' });
      logger.info({ chatId }, 'Telegram message sent');
    } catch (err: any) {
      logger.error({ err: err.message, data: err?.response?.data }, 'Failed to send Telegram message');
    }
  }
}

export const telegramService = new TelegramService();
