import { Ticket, CodeCache } from '@prisma/client';
import { gitlabService } from './gitlabService.js';
import { prisma } from '../db/client.js';
import { logger } from '../utils/logger.js';
import { buildAnalysisPrompt } from './ai/prompts.js';
import { callLLM } from './ai/llmClient.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { searchCodeCache } from './codeCacheService.js';

export interface SuspectedFileResult {
  project: string;
  repoUrl: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  snippet: string;
}

export interface AnalysisResult {
  summary: string;
  rootCause: string;
  suggestedFix: string;
  severity: 'low' | 'medium' | 'high';
  suspectedFiles: SuspectedFileResult[];
}

function extractKeywords(text: string): string[] {
  const candidates = new Set<string>();
  const words = text.split(/\W+/).filter((w) => w.length > 3);
  words.forEach((w) => candidates.add(w.toLowerCase()));

  const endpointMatches = text.match(/\/[a-zA-Z0-9\/_-]+/g);
  endpointMatches?.forEach((m) => candidates.add(m.toLowerCase()));

  const errorCodes = text.match(/(500|404|403|401|400|timeout|exception|stacktrace)/gi);
  errorCodes?.forEach((e) => candidates.add(e.toLowerCase()));

  return Array.from(candidates).slice(0, 15);
}

function sliceSnippet(content: string, keywords: string[], radius = 5) {
  const lines = content.split(/\r?\n/);
  let index = 0;
  let found = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineLower = lines[i].toLowerCase();
    for (const kw of keywords) {
      if (kw && lineLower.includes(kw.toLowerCase())) {
        index = i;
        found += 1;
        break;
      }
    }
    if (found > 0) break;
  }
  const start = Math.max(0, index - radius);
  const end = Math.min(lines.length, index + radius);
  const snippet = lines.slice(start, end).join('\n');
  return { snippet, lineStart: start + 1, lineEnd: end };
}

function heuristicSummary(ticket: Ticket, suspected: SuspectedFileResult[]): AnalysisResult {
  const severity = suspected.length > 0 ? 'high' : 'medium';
  const summary = `Likely relates to ${suspected[0]?.filePath || 'application logic'} based on the reported message.`;
  const rootCause = suspected.length
    ? `The report mentions keywords that appear in ${suspected[0].filePath}. The surrounding code is likely handling the failing path.`
    : 'No direct code match found; manual investigation needed.';
  const suggestedFix = suspected.length
    ? `Review ${suspected[0].filePath} for recent changes. Add logging around the failing path and validate inputs or API responses. Consider writing a regression test to cover the scenario.`
    : 'Reproduce the issue locally with the provided message and add defensive checks/logging.';
  return { summary, rootCause, suggestedFix, severity: severity as 'low' | 'medium' | 'high', suspectedFiles: suspected };
}

export async function analyzeTicket(ticket: Ticket): Promise<AnalysisResult> {
  const keywords = extractKeywords(ticket.rawMessage);
  logger.info({ keywords, ticketId: ticket.id }, 'Starting analysis');
  const cfg = getRuntimeConfig();

  // Try cache first
  const cached = await searchCodeCache(keywords, cfg.ai.maxCodeSnippets);
  let candidates: any[] = cached.map((c: CodeCache) => {
    return {
      project: { id: c.projectId, name: c.projectName, path_with_namespace: '', default_branch: null, web_url: '' },
      filePath: c.filePath,
      content: c.content,
      webUrl: '',
    };
  });

  // Fallback to live fetch if cache is empty
  if (candidates.length === 0) {
    candidates = await gitlabService.findCandidateFiles(keywords, cfg.ai.maxCodeSnippets);
  }
  const suspectedFiles: SuspectedFileResult[] = candidates.map((c) => {
    const { snippet, lineStart, lineEnd } = sliceSnippet(c.content, keywords);
    return {
      project: c.project.name,
      repoUrl: c.webUrl,
      filePath: c.filePath,
      lineStart,
      lineEnd,
      snippet,
    };
  });

  let analysis = heuristicSummary(ticket, suspectedFiles);

  // Try LLM for richer reasoning if configured
  try {
    const aiCfg = getRuntimeConfig().ai;
    const prompt = buildAnalysisPrompt({
      ticketMessage: ticket.rawMessage,
      snippets: suspectedFiles.map((s) => ({
        project: s.project,
        path: s.filePath,
        snippet: s.snippet,
        url: s.repoUrl,
      })),
    });
    const llmResult = await callLLM(prompt, aiCfg);
    if (llmResult) {
      analysis = {
        summary: llmResult.summary,
        rootCause: llmResult.rootCause,
        suggestedFix: llmResult.suggestedFix,
        severity: llmResult.severity,
        suspectedFiles,
      };
    }
  } catch (err: any) {
    logger.warn({ err: err.message }, 'LLM analysis failed, using heuristic');
  }

  const report = await prisma.analysisReport.create({
    data: {
      ticketId: ticket.id,
      summary: analysis.summary,
      rootCause: analysis.rootCause,
      suggestedFix: analysis.suggestedFix,
      severity: analysis.severity,
      suspected: {
        create: suspectedFiles.map((s) => ({
          projectName: s.project,
          repoUrl: s.repoUrl,
          filePath: s.filePath,
          lineStart: s.lineStart,
          lineEnd: s.lineEnd,
          snippet: s.snippet,
        })),
      },
    },
    include: { suspected: true },
  });

  logger.info({ ticketId: ticket.id, suspected: suspectedFiles.length }, 'Analysis complete');

  return analysis;
}
