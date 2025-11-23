import axios from 'axios';
import { logger } from '../../utils/logger.js';

interface LLMResponse {
  summary: string;
  rootCause: string;
  suggestedFix: string;
  severity: 'low' | 'medium' | 'high';
}

export async function callLLM(
  prompt: string,
  aiConfig: { apiKey?: string; model: string; baseUrl?: string }
): Promise<LLMResponse | null> {
  if (!aiConfig.apiKey) {
    logger.warn('AI_API_KEY not set, skipping LLM call');
    return null;
  }

  const base = (aiConfig.baseUrl || 'https://api.openai.com').replace(/\/$/, '');
  const url = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;

  try {
    const res = await axios.post(
      url,
      {
        model: aiConfig.model,
        messages: [
          { role: 'system', content: 'You are an expert software diagnostician.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.2,
      },
      {
        headers: {
          Authorization: `Bearer ${aiConfig.apiKey}`,
          'Content-Type': 'application/json',
        },
      }
    );

    const content = res.data.choices?.[0]?.message?.content as string;
    if (!content) return null;

    const severityMatch = content.match(/severity:\s*(low|medium|high)/i);
    const severity = (severityMatch?.[1]?.toLowerCase() || 'medium') as 'low' | 'medium' | 'high';

    return {
      summary: content.split('Root cause')[0]?.trim() || content,
      rootCause: content,
      suggestedFix: content,
      severity,
    };
  } catch (err: any) {
    logger.warn({ err: err.message, status: err?.response?.status, data: err?.response?.data }, 'LLM call failed');
    return null;
  }
}
