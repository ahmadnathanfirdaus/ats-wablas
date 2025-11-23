import axios from 'axios';
import { logger } from '../utils/logger.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

class WhatsAppCloudService {
  async sendText(to: string, message: string) {
    const cfg = getRuntimeConfig();
    const url = `https://graph.facebook.com/v17.0/${cfg.whatsapp.phoneNumberId}/messages`;
    try {
      await axios.post(
        url,
        {
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: message },
        },
        {
          headers: {
            Authorization: `Bearer ${cfg.whatsapp.accessToken}`,
            'Content-Type': 'application/json',
          },
        }
      );
      logger.info({ to }, 'WhatsApp message sent');
    } catch (err: any) {
      logger.error({ err: err.message, status: err?.response?.status, data: err?.response?.data }, 'Failed to send WhatsApp message');
      throw err;
    }
  }
}

export const whatsappService = new WhatsAppCloudService();
