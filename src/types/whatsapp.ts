export interface WablasWebhookPayload {
  data?: any;
  message?: string;
  phone?: string;
  group_id?: string;
  id?: string;
  pushName?: string;
  [key: string]: any;
}

export interface ParsedWablasMessage {
  groupId: string | undefined;
  text: string | undefined;
  sender: string | undefined;
  messageId: string | undefined;
}
