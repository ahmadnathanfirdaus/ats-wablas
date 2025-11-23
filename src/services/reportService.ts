import { Ticket } from '@prisma/client';
import { format, utcToZonedTime } from 'date-fns-tz';
import { AnalysisResult } from './analysisService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

export function formatReport(ticket: Ticket, analysis: AnalysisResult) {
  const cfg = getRuntimeConfig();
  const zoned = utcToZonedTime(new Date(ticket.createdAt), cfg.timezone);
  const dateStr = format(zoned, 'yyyy-MM-dd HH:mm zzz');

  const suspectedList = analysis.suspectedFiles
    .map(
      (s) => `- **${s.project}** — \
${s.filePath} (Lines ${s.lineStart}-${s.lineEnd}) \
[View in GitLab](${s.repoUrl}#L${s.lineStart}-${s.lineEnd})\n\n\`\`\`\n${s.snippet}\n\`\`\``
    )
    .join('\n\n');

  const markdown = `# Ticket #${ticket.id}

**Reported:** ${dateStr}
**Source:** WhatsApp Group ${ticket.whatsappGroupId || ''}

## Original Message
${ticket.rawMessage}

## Summary
${analysis.summary}

## Suspected Files
${suspectedList || 'No direct file matches found.'}

## Root Cause
${analysis.rootCause}

## Suggested Fix
${analysis.suggestedFix}
`;

  const htmlSuspected = analysis.suspectedFiles
    .map(
      (s) => `
      <li>
        <strong>${s.project}</strong> — ${s.filePath} (Lines ${s.lineStart}-${s.lineEnd})<br/>
        <a href="${s.repoUrl}#L${s.lineStart}-${s.lineEnd}">View in GitLab</a>
        <pre style="background:#f4f4f4;padding:10px">${escapeHtml(s.snippet)}</pre>
      </li>
    `
    )
    .join('');

  const html = `
    <h1>Ticket #${ticket.id}</h1>
    <p><strong>Reported:</strong> ${dateStr}</p>
    <p><strong>Source:</strong> WhatsApp Group ${ticket.whatsappGroupId || ''}</p>
    <h2>Original Message</h2>
    <p>${escapeHtml(ticket.rawMessage)}</p>
    <h2>Summary</h2>
    <p>${escapeHtml(analysis.summary)}</p>
    <h2>Suspected Files</h2>
    <ul>${htmlSuspected || '<li>No direct file matches found.</li>'}</ul>
    <h2>Root Cause</h2>
    <p>${escapeHtml(analysis.rootCause)}</p>
    <h2>Suggested Fix</h2>
    <p>${escapeHtml(analysis.suggestedFix)}</p>
  `;

  return { markdown, html };
}

export function formatWhatsAppSummary(ticket: Ticket, analysis: AnalysisResult) {
  const cfg = getRuntimeConfig();
  const zoned = utcToZonedTime(new Date(ticket.createdAt), cfg.timezone);
  const dateStr = format(zoned, 'yyyy-MM-dd HH:mm zzz');
  const topFile = analysis.suspectedFiles[0];
  const link = topFile ? `${topFile.repoUrl}#L${topFile.lineStart}-${topFile.lineEnd}` : '';
  return `Ticket #${ticket.id} received ${dateStr}. Suspected: ${topFile?.filePath || 'no match yet'}. Summary: ${analysis.summary}. ${link ? 'GitLab: ' + link : ''}`;
}

function escapeHtml(str: string) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
