import { logger } from '../utils/logger.js';

export type MessageCategory = 'report' | 'chatter' | 'unknown';

const keywords = ['bug', 'error', 'exception', 'issue', 'fail', 'broken', '500', 'crash', 'not working', 'invalid'];

export function classifyMessage(text: string): MessageCategory {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return 'unknown';
  const hits = keywords.filter((k) => lower.includes(k)).length;
  if (hits >= 2) return 'report';
  if (hits === 1 && lower.length > 40) return 'report';
  return 'chatter';
}
