import { prisma } from '../db/client.js';
import { config as baseConfig } from '../config/index.js';
import { logger } from '../utils/logger.js';

export interface RuntimeConfig {
  timezone: string;
  gitlab: {
    baseUrl: string;
    groupId: string;
    token: string;
    defaultBranch: string;
  };
  whatsapp: {
    verifyToken: string;
    accessToken: string;
    phoneNumberId: string;
    expectedGroupId?: string;
    webhookSecret?: string;
  };
  notify: {
    emailList: string[];
    wablasList: string[];
    wablasNumbers: string[];
    wablasGroups: string[];
    whatsappNumbers: string[];
    whatsappGroups: string[];
    telegramChats: string[];
  };
  ai: {
    provider: string;
    apiKey?: string;
    model: string;
    embeddingsModel: string;
    maxCodeSnippets: number;
    baseUrl: string;
  };
  telegram: {
    botToken: string;
    chatIds: string[];
  };
  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
    to: string[];
  };
}

const keyMap = {
  gitlab_base_url: 'gitlab.baseUrl',
  gitlab_group_id: 'gitlab.groupId',
  gitlab_token: 'gitlab.token',
  gitlab_default_branch: 'gitlab.defaultBranch',
  whatsapp_verify_token: 'whatsapp.verifyToken',
  whatsapp_access_token: 'whatsapp.accessToken',
  whatsapp_phone_number_id: 'whatsapp.phoneNumberId',
  whatsapp_expected_group_id: 'whatsapp.expectedGroupId',
  whatsapp_webhook_secret: 'whatsapp.webhookSecret',
  notify_email_list: 'notify.emailList',
  notify_wablas_list: 'notify.wablasList',
  notify_wablas_numbers: 'notify.wablasNumbers',
  notify_wablas_groups: 'notify.wablasGroups',
  notify_whatsapp_numbers: 'notify.whatsappNumbers',
  notify_whatsapp_groups: 'notify.whatsappGroups',
  notify_telegram_chats: 'notify.telegramChats',
  ai_provider: 'ai.provider',
  ai_api_key: 'ai.apiKey',
  ai_model: 'ai.model',
  ai_embeddings_model: 'ai.embeddingsModel',
  ai_max_code_snippets: 'ai.maxCodeSnippets',
  ai_base_url: 'ai.baseUrl',
  telegram_bot_token: 'telegram.botToken',
  telegram_chat_ids: 'telegram.chatIds',
  smtp_host: 'smtp.host',
  smtp_port: 'smtp.port',
  smtp_user: 'smtp.user',
  smtp_pass: 'smtp.pass',
  smtp_from: 'smtp.from',
  smtp_to: 'smtp.to',
  timezone: 'timezone',
} as const;

type KeyMap = keyof typeof keyMap;

 let runtimeConfig: RuntimeConfig = buildRuntimeConfig();

function buildRuntimeConfig(overrides?: Record<string, string>): RuntimeConfig {
  const merged = { ...baseConfig } as any;
  const apply = overrides || {};
  for (const [k, v] of Object.entries(apply)) {
    const path = keyMap[k as KeyMap];
    if (!path) continue;
    setNested(merged, path, normalizeValue(path, v));
  }
  return {
    timezone: merged.timezone,
    gitlab: merged.gitlab,
    whatsapp: merged.whatsapp,
    notify: {
      emailList: merged.notify?.emailList || baseConfig.notify.emailList,
      wablasList: merged.notify?.wablasList || baseConfig.notify.wablasList,
      wablasNumbers: merged.notify?.wablasNumbers || baseConfig.notify.wablasNumbers || [],
      wablasGroups: merged.notify?.wablasGroups || baseConfig.notify.wablasGroups || [],
      whatsappNumbers: merged.notify?.whatsappNumbers || baseConfig.notify.whatsappNumbers || [],
      whatsappGroups: merged.notify?.whatsappGroups || baseConfig.notify.whatsappGroups || [],
      telegramChats: merged.notify?.telegramChats || baseConfig.notify.telegramChats || [],
    },
    ai: merged.ai,
    smtp: merged.smtp,
    telegram: merged.telegram || { botToken: baseConfig.telegram?.botToken || '', chatIds: baseConfig.telegram?.chatIds || [] },
  } as RuntimeConfig;
}

function setNested(obj: any, path: string, value: any) {
  const parts = path.split('.');
  let current = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!current[p]) current[p] = {};
    current = current[p];
  }
  current[parts[parts.length - 1]] = value;
}

function normalizeValue(path: string, value: string) {
  if (path === 'ai.maxCodeSnippets' || path === 'smtp.port') return Number(value);
  if (path === 'smtp.to') return value.split(',').map((x) => x.trim());
  if (
    path === 'notify.emailList' ||
    path === 'notify.wablasList' ||
    path === 'notify.wablasNumbers' ||
    path === 'notify.wablasGroups' ||
    path === 'notify.whatsappNumbers' ||
    path === 'notify.whatsappGroups' ||
    path === 'notify.telegramChats' ||
    path === 'telegram.chatIds'
  )
    return value.split(',').map((x) => x.trim());
  return value;
}

export async function loadRuntimeConfig() {
  const rows = await prisma.config.findMany();
  const overrides: Record<string, string> = {};
  for (const row of rows) {
    if (row.key in keyMap) {
      overrides[row.key] = row.value;
    }
  }
  runtimeConfig = buildRuntimeConfig(overrides);
  logger.info({ overrides: rows.length }, 'Runtime config loaded');
}

export function getRuntimeConfig(): RuntimeConfig {
  return runtimeConfig;
}

export async function upsertConfigs(entries: Array<{ key: KeyMap; value: string; category: string }>) {
  for (const entry of entries) {
    await prisma.config.upsert({
      where: { key: entry.key },
      update: { value: entry.value, category: entry.category },
      create: { key: entry.key, value: entry.value, category: entry.category },
    });
  }
  await loadRuntimeConfig();
}

export async function listConfigs() {
  const rows = await prisma.config.findMany();
  const result: Record<string, string> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}
