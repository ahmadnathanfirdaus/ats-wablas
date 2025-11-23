import express from 'express';
import { logger } from '../utils/logger.js';
import { WablasWebhookPayload, ParsedWablasMessage } from '../types/whatsapp.js';
import { createTicket, updateTicketStatus } from '../services/ticketService.js';
import { whatsappService } from '../services/whatsappService.js';
import { analyzeTicket } from '../services/analysisService.js';
import { formatReport, formatWhatsAppSummary } from '../services/reportService.js';
import { sendAnalysisEmail } from '../services/emailService.js';
import { getRuntimeConfig } from '../services/runtimeConfigService.js';
import { classifyMessage } from '../services/classifierService.js';
import { recordChat } from '../services/chatCache.js';

export const whatsappRouter = express.Router();

// Wablas does not use a webhook verification handshake; respond OK for GET.
whatsappRouter.get('/', (_req, res) => res.status(200).send('ok'));

function parseWablas(body: WablasWebhookPayload): ParsedWablasMessage {
  const data = body.data || body;
  const text =
    data.message ||
    data.text ||
    data.body ||
    data.content ||
    (data.payload && data.payload.message) ||
    (body as any).message;
  const groupId =
    data.group?.group_id ||
    data.group_id ||
    data.groupId ||
    data.phone ||
    data.from ||
    data.chatId ||
    data.chat_id;
  const sender = data.pushName || data.sender || data.name || data.phone || data.wa_id;
  const messageId = data.id || data.message_id || data.key?.id;
  return { groupId, text, sender, messageId };
}

whatsappRouter.post('/', async (req, res) => {
  const payload = req.body as WablasWebhookPayload;
  logger.info({ payload }, 'Incoming Wablas webhook');

  const { groupId, text, sender, messageId } = parseWablas(payload);
  const cfg = getRuntimeConfig();

  if (cfg.wablas.expectedGroupId && groupId !== cfg.wablas.expectedGroupId) {
    logger.info({ groupId }, 'Ignoring message from unexpected group (filter enabled)');
    return res.sendStatus(200);
  }
  if (!text) {
    logger.info('Ignoring non-text/empty message');
    return res.sendStatus(200);
  }

  const category = classifyMessage(text);
  if (category !== 'report') {
    logger.info({ category }, 'Ignoring non-report message');
    return res.sendStatus(200);
  }

  recordChat(groupId || sender);

  const replyTarget = groupId || sender;
  if (!replyTarget) {
    logger.info('No reply target found');
    return res.sendStatus(200);
  }

  const ticket = await createTicket({
    sourceChannel: 'whatsapp',
    whatsappMessageId: messageId,
    whatsappGroupId: groupId,
    sender: sender || 'unknown',
    rawMessage: text,
  });

  await whatsappService.sendGroupMessage(replyTarget, `Ticket #${ticket.id} received. Running analysis now...`, !!groupId);

  setImmediate(async () => {
    try {
      await updateTicketStatus(ticket.id, 'IN_PROGRESS');
      const analysis = await analyzeTicket(ticket);
      await updateTicketStatus(ticket.id, 'DONE');
      const { html } = formatReport(ticket, analysis);
      await sendAnalysisEmail(`Ticket #${ticket.id} Analysis`, html);
      const summary = formatWhatsAppSummary(ticket, analysis);
      const groupTargets = new Set<string>();
      const numberTargets = new Set<string>();
      if (replyTarget) {
        if (groupId) groupTargets.add(replyTarget);
        else numberTargets.add(replyTarget);
      }
      (cfg.notify.wablasGroups || []).forEach((g) => groupTargets.add(g));
      (cfg.notify.wablasList || []).forEach((g) => groupTargets.add(g)); // backward compatibility
      (cfg.notify.wablasNumbers || []).forEach((n) => numberTargets.add(n));

      for (const target of groupTargets) {
        await whatsappService.sendGroupMessage(target, summary, true);
      }
      for (const target of numberTargets) {
        await whatsappService.sendGroupMessage(target, summary, false);
      }
    } catch (err: any) {
      logger.error({ err: err.message }, 'Analysis failed');
      await updateTicketStatus(ticket.id, 'FAILED');
    }
  });

  res.sendStatus(200);
});
