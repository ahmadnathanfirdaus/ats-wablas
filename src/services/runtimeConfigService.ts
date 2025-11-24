import { prisma } from '../db/client.js';
import { config as baseConfig } from '../config/index.js';
import { logger } from '../utils/logger.js';

export interface RuntimeConfig {
  timezone: string;
  gitlab: {
    baseUrl: string;
    projectPaths: string[];
    token: string;
    defaultBranch: string;
  };
  wablas: {
    baseUrl: string;
    token: string;
    deviceId?: string;
    secretKey?: string;
    expectedGroupId?: string;
  };
  notify: {
    emailList: string[];
    wablasList: string[];
    wablasNumbers: string[];
    wablasGroups: string[];
  };
  ai: {
    provider: string;
    apiKey?: string;
    model: string;
    embeddingsModel: string;
    maxCodeSnippets: number;
    baseUrl: string;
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
  gitlab_projects: 'gitlab.projectPaths',
  gitlab_token: 'gitlab.token',
  gitlab_default_branch: 'gitlab.defaultBranch',
  wablas_base_url: 'wablas.baseUrl',
  wablas_token: 'wablas.token',
  wablas_device_id: 'wablas.deviceId',
  wablas_secret_key: 'wablas.secretKey',
  wablas_expected_group_id: 'wablas.expectedGroupId',
  notify_email_list: 'notify.emailList',
  notify_wablas_list: 'notify.wablasList',
  notify_wablas_numbers: 'notify.wablasNumbers',
  notify_wablas_groups: 'notify.wablasGroups',
  ai_provider: 'ai.provider',
  ai_api_key: 'ai.apiKey',
  ai_model: 'ai.model',
  ai_embeddings_model: 'ai.embeddingsModel',
  ai_max_code_snippets: 'ai.maxCodeSnippets',
  ai_base_url: 'ai.baseUrl',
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
    wablas: merged.wablas,
    notify: {
      emailList: merged.notify?.emailList || baseConfig.notify.emailList,
      wablasList: merged.notify?.wablasList || baseConfig.notify.wablasList,
      wablasNumbers: merged.notify?.wablasNumbers || baseConfig.notify.wablasNumbers || [],
      wablasGroups: merged.notify?.wablasGroups || baseConfig.notify.wablasGroups || [],
    },
    ai: merged.ai,
    smtp: merged.smtp,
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
  if (path === 'gitlab.projectPaths') return value.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  if (path === 'notify.emailList' || path === 'notify.wablasList' || path === 'notify.wablasNumbers' || path === 'notify.wablasGroups')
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
