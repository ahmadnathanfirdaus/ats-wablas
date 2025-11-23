import { CodeCache } from '@prisma/client';
import { prisma } from '../db/client.js';
import { logger } from '../utils/logger.js';

export async function upsertCodeCache(entries: Array<{ projectId: number; projectName: string; filePath: string; content: string }>) {
  for (const entry of entries) {
    await prisma.codeCache.upsert({
      where: { projectId_filePath: { projectId: entry.projectId, filePath: entry.filePath } },
      update: { content: entry.content, projectName: entry.projectName, lastSynced: new Date() },
      create: { ...entry },
    });
  }
  logger.info({ count: entries.length }, 'Code cache upserted');
}

export async function searchCodeCache(keywords: string[], limit: number): Promise<CodeCache[]> {
  const all = await prisma.codeCache.findMany({ take: 500 });
  const lowered = keywords.map((k) => k.toLowerCase()).filter(Boolean);
  const scored = all
    .map((item: CodeCache) => {
      const text = `${item.filePath}\n${item.content}`.toLowerCase();
      const score = lowered.reduce((acc: number, kw: string) => acc + (text.includes(kw) ? 1 : 0), 0);
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
  return scored;
}

export async function listCachedFiles(limit = 50) {
  return prisma.codeCache.findMany({ orderBy: { lastSynced: 'desc' }, take: limit });
}
