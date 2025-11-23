export interface WhatsAppContact {
  profile?: { name?: string };
  wa_id?: string;
}

export interface WhatsAppMessage {
  id: string;
  from: string;
  timestamp?: string;
  text?: { body: string };
  type: string;
}

export interface WhatsAppWebhookPayload {
  entry: Array<{
    id: string;
    changes: Array<{
      value: {
        messages?: WhatsAppMessage[];
        contacts?: WhatsAppContact[];
        metadata?: { display_phone_number?: string; phone_number_id?: string };
      };
      field: string;
    }>;
  }>;
}

export interface ParsedMessage {
  from: string;
  body: string;
  messageId: string;
  phoneNumberId?: string;
  contactName?: string;
}
