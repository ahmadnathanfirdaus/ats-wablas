import axios from 'axios';
import { logger } from '../utils/logger.js';
import { getRuntimeConfig, loadRuntimeConfig } from './runtimeConfigService.js';

class WablasService {
  async sendGroupMessage(targetId: string, message: string, explicitIsGroup?: boolean) {
    // Always pull the latest runtime config to ensure DB overrides are applied.
    await loadRuntimeConfig();
    const cfg = getRuntimeConfig();
    const base = cfg.wablas.baseUrl.replace(/\/$/, '');
    const token = (cfg.wablas.token || '').trim();
    const secret = (cfg.wablas.secretKey || '').trim();
    if (!token) throw new Error('Wablas token is not configured');

    const authToken = secret ? `${token}.${secret}` : token;
    const headers = { Authorization: authToken, 'Content-Type': 'application/json' };
    const isGroup = explicitIsGroup ?? (/@g\.us$|-/i.test(targetId) || targetId.toLowerCase().includes('g.us'));

    // API v2 payload
    const payloadV2: any = {
      data: [
        {
          phone: targetId,
          message,
          isGroup: isGroup ? 'true' : 'false',
        },
      ],
    };
    if (cfg.wablas.deviceId) payloadV2.device_id = cfg.wablas.deviceId;

    const primaryUrl = `${base}/api/v2/send-message`;
    try {
      await axios.post(primaryUrl, payloadV2, { headers });
      logger.info({ targetId, isGroup }, 'Wablas message sent via v2');
      return;
    } catch (err: any) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      logger.warn({ err: err.message, status, data, targetId }, 'Primary Wablas v2 send failed, trying v1');
    }

    // API v1 form fallback
    const fbHeaders = { Authorization: authToken };
    const fbUrl = `${base}/api/send-message`;
    const fbPayload = new URLSearchParams();
    fbPayload.append('phone', targetId);
    fbPayload.append('message', message);
    fbPayload.append('isGroup', isGroup ? 'true' : 'false');
    if (cfg.wablas.deviceId) fbPayload.append('device_id', cfg.wablas.deviceId);
    try {
      await axios.post(fbUrl, fbPayload, { headers: fbHeaders });
      logger.info({ targetId, isGroup }, 'Wablas fallback v1 send-message succeeded');
      return;
    } catch (err2: any) {
      logger.warn({ err: err2.message, status: err2?.response?.status, data: err2?.response?.data, targetId }, 'Fallback v1 failed, trying simple GET');
    }

    // Simple GET fallback
    const query = new URLSearchParams({
      phone: targetId,
      message,
      token: cfg.wablas.token,
      isGroup: isGroup ? 'true' : 'false',
    });
    const getUrl = `${base}/api/send-message?${query.toString()}`;
    try {
      await axios.get(getUrl, { headers: { Authorization: authToken } });
      logger.info({ targetId, isGroup }, 'Wablas GET send-message succeeded');
      return;
    } catch (err3: any) {
      logger.error({ err: err3.message, status: err3?.response?.status, data: err3?.response?.data, targetId }, 'All Wablas send attempts failed');
      throw err3;
    }
  }

  async testConnection() {
    await loadRuntimeConfig();
    const cfg = getRuntimeConfig();
    // Simple GET to profile endpoint if available; fallback to no-op success.
    const base = cfg.wablas.baseUrl.replace(/\/$/, '');
    const token = (cfg.wablas.token || '').trim();
    const secret = (cfg.wablas.secretKey || '').trim();
    const authToken = secret ? `${token}.${secret}` : token;
    const url = `${base}/api/profile`;
    try {
      const res = await axios.get(url, { headers: { Authorization: authToken } });
      return res.data;
    } catch (err: any) {
      logger.warn({ err: err.message }, 'Wablas profile check failed');
      throw err;
    }
  }

  async listChats() {
    await loadRuntimeConfig();
    const cfg = getRuntimeConfig();
    const base = cfg.wablas.baseUrl.replace(/\/$/, '');
    const token = (cfg.wablas.token || '').trim();
    const secret = (cfg.wablas.secretKey || '').trim();
    const authToken = secret ? `${token}.${secret}` : token;
    const headers = { Authorization: authToken };
    // Primary attempt: v2 contact list
    const primaryUrl = `${base}/api/v2/contact`;
    try {
      const res = await axios.get(primaryUrl, { headers });
      return res.data;
    } catch (err: any) {
      logger.warn({ err: err.message, status: err?.response?.status, data: err?.response?.data }, 'Wablas contact v2 failed, trying fallback');
      const fallbacks = [`${base}/api/contact`, `${base}/api/chats`];
      for (const url of fallbacks) {
        try {
          const res = await axios.get(url, { headers });
          return res.data;
        } catch (err2: any) {
          logger.warn({ err: err2.message, status: err2?.response?.status, url }, 'Wablas fallback list failed');
        }
      }
      throw err;
    }
  }
}

export const whatsappService = new WablasService();
