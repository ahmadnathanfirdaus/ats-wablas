import { prisma } from '../db/client.js';
import { logger } from '../utils/logger.js';

export async function createTicket(params: {
  sourceChannel: string;
  whatsappMessageId?: string;
  whatsappGroupId?: string;
  sender?: string;
  rawMessage: string;
}) {
  if (params.whatsappMessageId) {
    const existing = await prisma.ticket.findUnique({ where: { whatsappMessageId: params.whatsappMessageId } });
    if (existing) {
      logger.info({ ticketId: existing.id }, 'Ticket already exists for this WhatsApp message');
      return existing;
    }
  }
  const ticket = await prisma.ticket.create({
    data: {
      sourceChannel: params.sourceChannel,
      whatsappMessageId: params.whatsappMessageId,
      whatsappGroupId: params.whatsappGroupId,
      sender: params.sender,
      rawMessage: params.rawMessage,
    },
  });
  logger.info({ ticketId: ticket.id }, 'Ticket created');
  return ticket;
}

export async function updateTicketStatus(ticketId: number, status: string) {
  await prisma.ticket.update({ where: { id: ticketId }, data: { status } });
  logger.info({ ticketId, status }, 'Ticket updated');
}
