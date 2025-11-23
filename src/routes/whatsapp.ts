import express from 'express';
import crypto from 'crypto';
import { logger } from '../utils/logger.js';
import { createTicket, updateTicketStatus } from '../services/ticketService.js';
import { whatsappService } from '../services/whatsappService.js';
import { analyzeTicket } from '../services/analysisService.js';
import { formatReport, formatWhatsAppSummary } from '../services/reportService.js';
import { sendAnalysisEmail } from '../services/emailService.js';
import { getRuntimeConfig } from '../services/runtimeConfigService.js';
import { classifyMessage } from '../services/classifierService.js';
import { recordChat } from '../services/chatCache.js';
import { WhatsAppWebhookPayload, ParsedMessage } from '../types/whatsapp.js';
import { telegramService } from '../services/telegramService.js';

export const whatsappRouter = express.Router();

whatsappRouter.get('/', (req, res) => {
  const verifyToken = getRuntimeConfig().whatsapp.verifyToken;
  const hubMode = req.query['hub.mode'];
  const hubToken = req.query['hub.verify_token'];
  const hubChallenge = req.query['hub.challenge'];
  if (hubMode === 'subscribe' && hubToken === verifyToken) {
    logger.info('Webhook verified');
    return res.status(200).send(hubChallenge);
  }
  return res.status(403).send('Forbidden');
});

function verifySignature(req: express.Request) {
  const secret = getRuntimeConfig().whatsapp.webhookSecret;
  if (!secret) return true;
  const signature = req.get('X-Hub-Signature-256');
  if (!signature) return false;
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(req.rawBody || '');
  const expected = `sha256=${hmac.digest('hex')}`;
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function parsePayload(payload: WhatsAppWebhookPayload): ParsedMessage[] {
  const messages: ParsedMessage[] = [];
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      const waMessages = value.messages || [];
      const contacts = value.contacts || [];
      for (const msg of waMessages) {
        if (msg.type !== 'text' || !msg.text?.body) continue;
        messages.push({
          from: msg.from,
          body: msg.text.body,
          messageId: msg.id,
          phoneNumberId: value.metadata?.phone_number_id,
          contactName: contacts[0]?.profile?.name,
        });
      }
    }
  }
  return messages;
}

whatsappRouter.post('/', async (req, res) => {
  if (!verifySignature(req)) {
    return res.status(401).send('Invalid signature');
  }

  const payload = req.body as WhatsAppWebhookPayload;
  logger.info({ payload }, 'Incoming WhatsApp payload');

  const messages = parsePayload(payload);
  const cfg = getRuntimeConfig();

  for (const msg of messages) {
    if (cfg.whatsapp.expectedGroupId && msg.from !== cfg.whatsapp.expectedGroupId) {
      logger.info({ from: msg.from }, 'Ignoring message from unexpected sender');
      continue;
    }

    const category = classifyMessage(msg.body);
    if (category !== 'report') {
      logger.info({ category }, 'Ignoring non-report message');
      continue;
    }

    recordChat(msg.from);

    const ticket = await createTicket({
      sourceChannel: 'whatsapp',
      whatsappMessageId: msg.messageId,
      whatsappGroupId: msg.from,
      sender: msg.contactName || msg.from,
      rawMessage: msg.body,
    });

    // Acknowledge
    await whatsappService.sendText(msg.from, `Ticket #${ticket.id} received. Running analysis now...`);

    setImmediate(async () => {
      try {
        await updateTicketStatus(ticket.id, 'IN_PROGRESS');
        const analysis = await analyzeTicket(ticket);
        await updateTicketStatus(ticket.id, 'DONE');
        const { html } = formatReport(ticket, analysis);
        await sendAnalysisEmail(`Ticket #${ticket.id} Analysis`, html);
        const summary = formatWhatsAppSummary(ticket, analysis);

        const targets = new Set<string>();
        targets.add(msg.from);
        (cfg.notify.whatsappGroups || []).forEach((g) => targets.add(g));
        (cfg.notify.whatsappNumbers || []).forEach((n) => targets.add(n));
        (cfg.notify.wablasGroups || []).forEach((g) => targets.add(g)); // legacy
        (cfg.notify.wablasNumbers || []).forEach((n) => targets.add(n)); // legacy
        (cfg.notify.telegramChats || []).forEach((t) => targets.add(t));

        for (const t of targets) {
          await whatsappService.sendText(t, summary);
          if (cfg.telegram?.botToken) {
            await telegramService.sendMessage(t, summary);
          }
        }
      } catch (err: any) {
        logger.error({ err: err.message }, 'Analysis failed');
        await updateTicketStatus(ticket.id, 'FAILED');
      }
    });
  }

  res.sendStatus(200);
});
