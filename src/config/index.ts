import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  PORT: z.string().default('3000'),
  LOG_LEVEL: z.string().default('info'),
  TIMEZONE: z.string().default('Asia/Jakarta'),

  GITLAB_BASE_URL: z.string(),
  GITLAB_PROJECTS: z.string().default(''),
  GITLAB_TOKEN: z.string(),
  GITLAB_DEFAULT_BRANCH: z.string().default('main'),

  WABLAS_BASE_URL: z.string().default(''),
  WABLAS_TOKEN: z.string().default(''),
  WABLAS_DEVICE_ID: z.string().optional(),
  WABLAS_SECRET_KEY: z.string().optional(),
  WABLAS_EXPECTED_GROUP_ID: z.string().optional(),

  NOTIFY_EMAILS: z.string().optional(),
  WABLAS_NOTIFY_LIST: z.string().optional(),
  WABLAS_NOTIFY_NUMBERS: z.string().optional(),
  WABLAS_NOTIFY_GROUPS: z.string().optional(),

  AI_PROVIDER: z.string().default('openai'),
  AI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('gpt-4'),
  AI_EMBEDDINGS_MODEL: z.string().default('text-embedding-3-small'),
  AI_MAX_CODE_SNIPPETS: z.string().default('3'),
  AI_BASE_URL: z.string().default('https://api.openai.com'),

  SMTP_HOST: z.string(),
  SMTP_PORT: z.string(),
  SMTP_USER: z.string(),
  SMTP_PASS: z.string(),
  SMTP_FROM: z.string(),
  SMTP_TO: z.string(),

  DATABASE_URL: z.string(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables', parsed.error.format());
  process.exit(1);
}

const env = parsed.data;

function splitList(val?: string | null) {
  if (!val) return [];
  return val
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export const config = {
  port: parseInt(env.PORT, 10),
  logLevel: env.LOG_LEVEL,
  timezone: env.TIMEZONE,
  gitlab: {
    baseUrl: env.GITLAB_BASE_URL,
    projectPaths: splitList(env.GITLAB_PROJECTS),
    token: env.GITLAB_TOKEN,
    defaultBranch: env.GITLAB_DEFAULT_BRANCH,
  },
  wablas: {
    baseUrl: env.WABLAS_BASE_URL,
    token: env.WABLAS_TOKEN,
    deviceId: env.WABLAS_DEVICE_ID,
    secretKey: env.WABLAS_SECRET_KEY,
    expectedGroupId: env.WABLAS_EXPECTED_GROUP_ID || '',
  },
  notify: {
    emailList: env.NOTIFY_EMAILS ? env.NOTIFY_EMAILS.split(',').map((x) => x.trim()).filter(Boolean) : [],
    wablasList: env.WABLAS_NOTIFY_LIST ? env.WABLAS_NOTIFY_LIST.split(',').map((x) => x.trim()).filter(Boolean) : [],
    wablasNumbers: env.WABLAS_NOTIFY_NUMBERS ? env.WABLAS_NOTIFY_NUMBERS.split(',').map((x) => x.trim()).filter(Boolean) : [],
    wablasGroups: env.WABLAS_NOTIFY_GROUPS ? env.WABLAS_NOTIFY_GROUPS.split(',').map((x) => x.trim()).filter(Boolean) : [],
  },
  ai: {
    provider: env.AI_PROVIDER,
    apiKey: env.AI_API_KEY,
    model: env.AI_MODEL,
    embeddingsModel: env.AI_EMBEDDINGS_MODEL,
    maxCodeSnippets: parseInt(env.AI_MAX_CODE_SNIPPETS, 10),
    baseUrl: env.AI_BASE_URL,
  },
  smtp: {
    host: env.SMTP_HOST,
    port: parseInt(env.SMTP_PORT, 10),
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.SMTP_FROM,
    to: env.SMTP_TO.split(',').map((x) => x.trim()),
  },
  databaseUrl: env.DATABASE_URL,
};
