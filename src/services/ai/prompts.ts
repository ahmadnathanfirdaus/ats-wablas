export function buildAnalysisPrompt(params: {
  ticketMessage: string;
  snippets: Array<{ project: string; path: string; snippet: string; url: string }>;
}) {
  const snippetText = params.snippets
    .map(
      (s, i) => `Snippet ${i + 1} (${s.project} - ${s.path}):\n${s.snippet}\nGitLab: ${s.url}`
    )
    .join('\n\n');

  return `You are a senior engineer helping triage a production issue.\n\n` +
    `Ticket message:\n${params.ticketMessage}\n\n` +
    `Relevant code snippets:\n${snippetText}\n\n` +
    `Tasks:\n` +
    `1) Summarize the likely root cause and how the snippets relate.\n` +
    `2) Suggest concrete fix steps (code-level if possible).\n` +
    `3) Provide a severity (low/medium/high).`;
}
