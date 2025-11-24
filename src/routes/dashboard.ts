import express from 'express';
import { getRuntimeConfig, listConfigs, upsertConfigs } from '../services/runtimeConfigService.js';
import { logger } from '../utils/logger.js';
import { gitlabService } from '../services/gitlabService.js';
import { whatsappService } from '../services/whatsappService.js';
import { sendTestEmail } from '../services/emailService.js';
import { prisma } from '../db/client.js';
import { listCachedChats } from '../services/chatCache.js';

export const dashboardRouter = express.Router();

dashboardRouter.get('/', (_req, res) => {
  const cfg = getRuntimeConfig();
  res.type('html').send(renderDashboard(cfg));
});

dashboardRouter.get('/api/config', async (_req, res) => {
  const stored = await listConfigs();
  const runtime = getRuntimeConfig();
  res.json({ stored, runtime });
});

dashboardRouter.post('/api/config', async (req, res) => {
  const body = req.body || {};
  const entries: Array<{ key: any; value: string; category: string }> = [];

  function push(category: string, key: string, value?: string) {
    if (value === undefined || value === null || value === '') return;
    entries.push({ key, value, category });
  }

  const gitlab = body.gitlab || {};
  push('gitlab', 'gitlab_base_url', gitlab.baseUrl);
  push('gitlab', 'gitlab_projects', gitlab.projectPaths || gitlab.projects);
  push('gitlab', 'gitlab_token', gitlab.token);
  push('gitlab', 'gitlab_default_branch', gitlab.defaultBranch);

  const wablas = body.wablas || {};
  push('wablas', 'wablas_base_url', wablas.baseUrl);
  push('wablas', 'wablas_token', wablas.token);
  push('wablas', 'wablas_device_id', wablas.deviceId);
  push('wablas', 'wablas_secret_key', wablas.secretKey);
  push('wablas', 'wablas_expected_group_id', wablas.expectedGroupId);

  const notify = body.notify || {};
  push('notify', 'notify_email_list', notify.emailList);
  push('notify', 'notify_wablas_numbers', notify.wablasNumbers);
  push('notify', 'notify_wablas_groups', notify.wablasGroups);

  const ai = body.ai || {};
  push('ai', 'ai_provider', ai.provider);
  push('ai', 'ai_api_key', ai.apiKey);
  push('ai', 'ai_model', ai.model);
  push('ai', 'ai_embeddings_model', ai.embeddingsModel);
  push('ai', 'ai_max_code_snippets', ai.maxCodeSnippets);

  const smtp = body.smtp || {};
  push('smtp', 'smtp_host', smtp.host);
  push('smtp', 'smtp_port', smtp.port);
  push('smtp', 'smtp_user', smtp.user);
  push('smtp', 'smtp_pass', smtp.pass);
  push('smtp', 'smtp_from', smtp.from);
  push('smtp', 'smtp_to', smtp.to);

  if (entries.length === 0) return res.status(400).json({ error: 'No fields provided' });

  try {
    await upsertConfigs(entries as any);
    res.json({ status: 'ok' });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Failed to save config');
    res.status(500).json({ error: 'Failed to save config' });
  }
});

dashboardRouter.post('/api/test/gitlab', async (_req, res) => {
  try {
    const projects = await gitlabService.getConfiguredProjects();
    res.json({ ok: true, projectCount: projects.length, sample: projects[0]?.path_with_namespace });
  } catch (err: any) {
    logger.error({ err: err.message }, 'GitLab test failed');
    res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.post('/api/test/wablas-send', async (req, res) => {
  const { target, message, isGroup } = req.body || {};
  if (!target) return res.status(400).json({ ok: false, error: 'target required' });
  try {
    await whatsappService.sendGroupMessage(target, message || 'Test message from ATS dashboard', isGroup);
    res.json({ ok: true });
  } catch (err: any) {
    const status = err?.response?.status;
    const data = err?.response?.data;
    res.status(500).json({ ok: false, error: err.message, status, data });
  }
});

dashboardRouter.post('/api/test/email', async (req, res) => {
  const { to } = req.body || {};
  if (!to) return res.status(400).json({ ok: false, error: 'to required (comma list)' });
  try {
    const recipients = String(to).split(',').map((x: string) => x.trim()).filter(Boolean);
    await sendTestEmail(recipients, 'ATS Test Email', '<p>This is a test email from ATS dashboard.</p>');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get('/api/wablas/chats', async (_req, res) => {
  try {
    const data = await whatsappService.listChats();
    res.json({ ok: true, data });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message, status: err?.response?.status, data: err?.response?.data });
  }
});

dashboardRouter.get('/api/wablas/known', async (_req, res) => {
  try {
    const tickets = await prisma.ticket.findMany({
      select: { whatsappGroupId: true, sender: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string }> = [];
    for (const t of tickets) {
      if (t.whatsappGroupId && !seen.has(t.whatsappGroupId)) {
        seen.add(t.whatsappGroupId);
        list.push({ id: t.whatsappGroupId, name: 'Group/Chat (from tickets)' });
      }
      if (t.sender && !seen.has(t.sender)) {
        seen.add(t.sender);
        list.push({ id: t.sender, name: 'Sender (from tickets)' });
      }
    }
    for (const id of listCachedChats()) {
      if (!seen.has(id)) {
        seen.add(id);
        list.push({ id, name: 'Observed in webhook' });
      }
    }
    res.json({ ok: true, data: list });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get('/api/wablas/conversations', async (_req, res) => {
  try {
    const tickets = await prisma.ticket.findMany({
      select: { id: true, whatsappGroupId: true, sender: true, whatsappMessageId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ ok: true, data: tickets });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

function renderDashboard(cfg: ReturnType<typeof getRuntimeConfig>) {
  const initial = {
    gitlab: {
      baseUrl: cfg.gitlab.baseUrl || '',
      projectPaths: (cfg.gitlab.projectPaths || []).join('\n'),
      defaultBranch: cfg.gitlab.defaultBranch || '',
      token: '',
      tokenPresent: Boolean(cfg.gitlab.token),
    },
    wablas: {
      baseUrl: cfg.wablas.baseUrl || '',
      token: '',
      tokenPresent: Boolean(cfg.wablas.token),
      deviceId: cfg.wablas.deviceId || '',
      secretKey: '',
      secretKeyPresent: Boolean(cfg.wablas.secretKey),
      expectedGroupId: cfg.wablas.expectedGroupId || '',
    },
    ai: {
      provider: cfg.ai.provider || '',
      apiKey: '',
      apiKeyPresent: Boolean(cfg.ai.apiKey),
      model: cfg.ai.model || '',
      embeddingsModel: cfg.ai.embeddingsModel || '',
      maxCodeSnippets: String(cfg.ai.maxCodeSnippets || ''),
    },
    smtp: {
      host: cfg.smtp.host || '',
      port: String(cfg.smtp.port || ''),
      user: cfg.smtp.user || '',
      pass: '',
      passPresent: Boolean(cfg.smtp.pass),
      from: cfg.smtp.from || '',
      to: (cfg.smtp.to || []).join(', '),
    },
    notify: {
      emailList: (cfg.notify.emailList || []).join(', '),
      wablasNumbers: (cfg.notify.wablasNumbers || []).join(', '),
      wablasGroups: (cfg.notify.wablasGroups || []).join(', '),
    },
  };
  const initialBase64 = Buffer.from(JSON.stringify(initial)).toString('base64');

  return `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>ATS Setup Dashboard</title>
      <script>
        // Suppress Tailwind CDN production warning in console.
        (function() {
          const warn = console.warn;
          console.warn = function(...args) {
            if (typeof args[0] === 'string' && args[0].includes('cdn.tailwindcss.com should not be used in production')) return;
            return warn.apply(console, args);
          };
        })();
      </script>
      <script src="https://cdn.tailwindcss.com"></script>
      <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
      <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
      <style>
        body { background: #0f172a; }
      </style>
    </head>
    <body class="min-h-screen bg-slate-50 text-slate-900">
      <div id="root"></div>
      <script>
        window.__ATS_INITIAL__ = JSON.parse(atob('${initialBase64}'));
      </script>
      <script type="module">
        const { useState, useEffect } = React;
        const h = React.createElement;
        const initial = window.__ATS_INITIAL__ || {};

        const icons = {
          gitlab: 'M12 3l2.4 7.3H19l-5.2 3.8 2 6.4L12 16l-3.8 4.5 2-6.4L5 10.3h4.6z',
          whatsapp: 'M4 20l1.2-3.8A7 7 0 1117 17a7 7 0 01-7.5 3.2L6 21.5 4 20z M9.5 9.5c.3-.6.5-.6 1-.4.3.2 1 .5 1.4.6.3.1.5 0 .7-.2l.8-.9c.2-.2.4-.2.7 0s1.7 1.2 1.7 1.4.2.6-.2 1.2a3.8 3.8 0 01-2 1.7c-.5.1-.9.1-2-.3A7 7 0 019 11c-.6-.8-.6-1.5-.5-2 .1-.2.3-.3.5-.3h.5z',
          ai: 'M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 8.7l5.4-.8z',
          mail: 'M4 6h16a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2zm0 0l8 6 8-6',
          bell: 'M12 3a5 5 0 00-5 5v2.6c0 .5-.2 1-.5 1.4L5 14h14l-1.5-1.9a2 2 0 01-.5-1.4V8a5 5 0 00-5-5m0 0v-.5m0 13.5a2 2 0 01-2-2h4a2 2 0 01-2 2z',
          test: 'M9 18l-3-3 1.4-1.4L9 15.2l7.6-7.6L18 9z',
          chat: 'M5 6h14a2 2 0 012 2v6a2 2 0 01-2 2H8l-4 3V8a2 2 0 012-2z',
          radar: 'M12 4a8 8 0 108 8h-2a6 6 0 11-6-6V4z m0 0v5l3 3',
        };

        const Icon = ({ name, className = '' }) =>
          h(
            'svg',
            {
              className: className || 'h-5 w-5 text-indigo-600',
              viewBox: '0 0 24 24',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            },
            h('path', { d: icons[name] || icons.gitlab })
          );

        const Input = ({ label, value, onChange, placeholder = '', type = 'text', help }) =>
          h('div', { className: 'mb-3' }, [
            h('label', { className: 'block text-sm font-semibold text-slate-700' }, label),
            h('input', {
              className: 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400',
              value: value ?? '',
              type,
              placeholder,
              onChange: (e) => onChange(e.target.value),
            }),
            help ? h('p', { className: 'text-xs text-slate-500 mt-1' }, help) : null,
          ]);

        const TextArea = ({ label, value, onChange, placeholder = '', help }) =>
          h('div', { className: 'mb-3' }, [
            h('label', { className: 'block text-sm font-semibold text-slate-700' }, label),
            h('textarea', {
              className: 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400',
              value: value ?? '',
              placeholder,
              rows: 3,
              onChange: (e) => onChange(e.target.value),
            }),
            help ? h('p', { className: 'text-xs text-slate-500 mt-1' }, help) : null,
          ]);

        const SectionCard = ({ title, description, children, onSave, saving, saved, badge, icon, accent }) =>
          h('div', { className: 'rounded-2xl bg-white/95 shadow-lg shadow-indigo-100 border border-slate-100 p-5' }, [
            h('div', { className: 'flex items-start justify-between gap-3 mb-4' }, [
              h('div', null, [
                h('div', { className: 'flex items-center gap-3' }, [
                  icon
                    ? h('span', {
                        className:
                          'inline-flex h-10 w-10 items-center justify-center rounded-xl ' +
                          (accent || 'bg-indigo-50 text-indigo-600'),
                      }, [h(Icon, { name: icon, className: 'h-5 w-5' })])
                    : null,
                  h('div', null, [
                    h('h2', { className: 'text-lg font-semibold text-slate-900' }, title),
                    badge ? h('span', { className: 'mt-1 inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700' }, badge) : null,
                  ]),
                ]),
                description ? h('p', { className: 'text-sm text-slate-500 mt-1' }, description) : null,
              ]),
              onSave
                ? h(
                    'button',
                    {
                      onClick: onSave,
                      className:
                        'inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500',
                    },
                    saving ? 'Saving...' : saved ? 'Saved' : 'Save'
                  )
                : null,
            ]),
            children,
          ]);

        const Stat = ({ label, value, icon }) =>
          h('div', { className: 'rounded-xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white shadow-lg border border-slate-800 p-4 flex items-center gap-3' }, [
            icon ? h('span', { className: 'inline-flex h-10 w-10 items-center justify-center rounded-lg bg-white/10' }, [h(Icon, { name: icon, className: 'h-5 w-5 text-indigo-100' })]) : null,
            h('div', null, [
              h('p', { className: 'text-[11px] uppercase tracking-wide text-slate-300' }, label),
              h('p', { className: 'mt-0.5 text-lg font-semibold' }, value || '—'),
            ]),
          ]);

        const Pill = ({ text }) =>
          h('span', { className: 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700' }, text);

        const Divider = () => h('div', { className: 'h-px bg-slate-200 my-4' });

        function useSaver(section) {
          const [saving, setSaving] = useState(false);
          const [saved, setSaved] = useState(false);
          const save = async (data) => {
            const filtered = {};
            Object.entries(data || {}).forEach(([k, v]) => {
              if (v !== undefined && v !== null && String(v).trim() !== '') filtered[k] = v;
            });
            if (Object.keys(filtered).length === 0) {
              alert('Nothing to save for ' + section);
              return;
            }
            setSaving(true);
            setSaved(false);
            try {
              const res = await fetch('/dashboard/api/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ [section]: filtered }),
              });
              const ok = res.ok;
              setSaved(ok);
              if (!ok) {
                const body = await res.json().catch(() => ({}));
                alert('Failed to save ' + section + ': ' + (body.error || res.status));
              }
            } catch (err) {
              alert('Failed to save ' + section + ': ' + err?.message);
            } finally {
              setSaving(false);
              setTimeout(() => setSaved(false), 2000);
            }
          };
          return { save, saving, saved };
        }

        function App() {
          const [gitlab, setGitlab] = useState(initial.gitlab || {});
          const [wablas, setWablas] = useState(initial.wablas || {});
          const [ai, setAi] = useState(initial.ai || {});
          const [smtp, setSmtp] = useState(initial.smtp || {});
          const [notify, setNotify] = useState(initial.notify || {});

          const [sendTarget, setSendTarget] = useState('');
          const [sendMessage, setSendMessage] = useState('Test message from ATS dashboard');
          const [sendIsGroup, setSendIsGroup] = useState(false);
          const [emailTest, setEmailTest] = useState('');

          const [gitlabTest, setGitlabTest] = useState('');
          const [wablasTest, setWablasTest] = useState('');
          const [emailStatus, setEmailStatus] = useState('');
          const [chats, setChats] = useState([]);
          const [known, setKnown] = useState([]);
          const [conversations, setConversations] = useState([]);
          const [loadingChats, setLoadingChats] = useState(false);
          const [loadingKnown, setLoadingKnown] = useState(false);
          const [loadingConv, setLoadingConv] = useState(false);

          const gitlabSaver = useSaver('gitlab');
          const wablasSaver = useSaver('wablas');
          const aiSaver = useSaver('ai');
          const smtpSaver = useSaver('smtp');
          const notifySaver = useSaver('notify');

          const testGitlab = async () => {
            setGitlabTest('Testing...');
            const res = await fetch('/dashboard/api/test/gitlab', { method: 'POST' });
            const data = await res.json().catch(() => ({}));
            setGitlabTest(res.ok ? 'OK • ' + (data.projectCount || 0) + ' projects' + (data.sample ? ' (ex: ' + data.sample + ')' : '') : 'Failed • ' + (data.error || res.status));
          };

          const testWablas = async () => {
            if (!sendTarget) return alert('Enter a number or group id');
            setWablasTest('Sending...');
            const res = await fetch('/dashboard/api/test/wablas-send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ target: sendTarget, message: sendMessage, isGroup: sendIsGroup }),
            });
            const data = await res.json().catch(() => ({}));
            setWablasTest(res.ok ? 'Sent ✓' : 'Failed • ' + (data.error || res.status));
          };

          const testEmail = async () => {
            if (!emailTest) return alert('Enter at least one email');
            setEmailStatus('Sending...');
            const res = await fetch('/dashboard/api/test/email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: emailTest }),
            });
            const data = await res.json().catch(() => ({}));
            setEmailStatus(res.ok ? 'Sent ✓' : 'Failed • ' + (data.error || res.status));
          };

          const loadChats = async () => {
            setLoadingChats(true);
            const res = await fetch('/dashboard/api/wablas/chats');
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) {
              const entries = data.data?.data || data.data?.contacts || data.data || [];
              setChats(entries);
            } else {
              alert('Failed to load chats: ' + (data.error || res.status));
            }
            setLoadingChats(false);
          };

          const loadKnown = async () => {
            setLoadingKnown(true);
            const res = await fetch('/dashboard/api/wablas/known');
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) setKnown(data.data || []);
            else alert('Failed to load known chats: ' + (data.error || res.status));
            setLoadingKnown(false);
          };

          const loadConversations = async () => {
            setLoadingConv(true);
            const res = await fetch('/dashboard/api/wablas/conversations');
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) setConversations(data.data || []);
            else alert('Failed to load conversations: ' + (data.error || res.status));
            setLoadingConv(false);
          };

          const hero = h('div', { className: 'relative isolate overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-900 to-indigo-700 px-6 py-8 shadow-2xl text-white mb-8' }, [
            h('div', { className: 'absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,255,255,0.08),transparent_25%),radial-gradient(circle_at_80%_0%,rgba(255,255,255,0.05),transparent_25%)]' }),
            h('div', { className: 'relative max-w-5xl mx-auto flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between' }, [
              h('div', null, [
                h('p', { className: 'text-xs uppercase tracking-[0.2em] text-indigo-200 mb-1 flex items-center gap-2' }, [
                  h(Icon, { name: 'radar', className: 'h-4 w-4 text-indigo-100' }),
                  'Automated Ticketing System',
                ]),
                h('h1', { className: 'text-3xl font-bold leading-tight' }, 'Operations Control Panel'),
                h('p', { className: 'mt-2 text-indigo-100/80' }, 'Update connectors, notification channels, and run health checks without redeploying. Values here override environment variables at runtime.'),
              ]),
              h('div', { className: 'flex flex-wrap items-center gap-2 text-sm' }, [
                h(Pill, { text: initial.wablas?.baseUrl ? 'Wablas configured' : 'Wablas pending' }),
                h(Pill, { text: initial.gitlab?.baseUrl ? 'GitLab configured' : 'GitLab pending' }),
                h(Pill, { text: initial.smtp?.host ? 'Email configured' : 'Email pending' }),
              ]),
            ]),
          ]);

          const gitlabCard = h(
            SectionCard,
            {
              title: 'GitLab',
              description: 'Specify exact projects to scan (path_with_namespace).',
              onSave: () => gitlabSaver.save(gitlab),
              saving: gitlabSaver.saving,
              saved: gitlabSaver.saved,
              badge: gitlab.tokenPresent ? 'token stored' : 'token missing',
              icon: 'gitlab',
              accent: 'bg-amber-50 text-amber-600',
            },
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-3' }, [
              h(Input, { label: 'Base URL', value: gitlab.baseUrl, onChange: (v) => setGitlab({ ...gitlab, baseUrl: v }) }),
              h(TextArea, {
                label: 'Projects (one per line, path_with_namespace)',
                value: gitlab.projectPaths,
                onChange: (v) => setGitlab({ ...gitlab, projectPaths: v }),
                help: 'Example: org/backend-api or group/nested/app',
              }),
              h(Input, { label: 'Default Branch', value: gitlab.defaultBranch, onChange: (v) => setGitlab({ ...gitlab, defaultBranch: v }) }),
              h(Input, {
                label: 'Access Token',
                value: gitlab.token,
                onChange: (v) => setGitlab({ ...gitlab, token: v }),
                placeholder: gitlab.tokenPresent ? 'token stored (leave blank to keep)' : 'paste token',
              }),
            ])
          );

          const wablasCard = h(
            SectionCard,
            {
              title: 'WhatsApp via Wablas',
              description: 'Inbound webhooks and outbound notifications to chats/groups using your Wablas gateway.',
              onSave: () => wablasSaver.save(wablas),
              saving: wablasSaver.saving,
              saved: wablasSaver.saved,
              badge: wablas.tokenPresent ? 'token stored' : 'token missing',
              icon: 'whatsapp',
              accent: 'bg-emerald-50 text-emerald-600',
            },
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-3' }, [
              h(Input, { label: 'Base URL', value: wablas.baseUrl, onChange: (v) => setWablas({ ...wablas, baseUrl: v }) }),
              h(Input, {
                label: 'Token',
                value: wablas.token,
                onChange: (v) => setWablas({ ...wablas, token: v }),
                placeholder: wablas.tokenPresent ? 'token stored (leave blank to keep)' : 'paste token',
              }),
              h(Input, { label: 'Device ID', value: wablas.deviceId, onChange: (v) => setWablas({ ...wablas, deviceId: v }) }),
              h(Input, {
                label: 'Secret Key',
                value: wablas.secretKey,
                onChange: (v) => setWablas({ ...wablas, secretKey: v }),
                placeholder: wablas.secretKeyPresent ? 'secret stored (leave blank to keep)' : 'secret key',
              }),
              h(Input, {
                label: 'Expected Group ID (optional)',
                value: wablas.expectedGroupId,
                onChange: (v) => setWablas({ ...wablas, expectedGroupId: v }),
                help: 'Leave blank to accept any chat or group.',
              }),
            ])
          );

          const aiCard = h(
            SectionCard,
            {
              title: 'AI Model',
              description: 'Provider + models for text and code understanding.',
              onSave: () => aiSaver.save(ai),
              saving: aiSaver.saving,
              saved: aiSaver.saved,
              badge: ai.apiKeyPresent ? 'api key stored' : 'api key missing',
              icon: 'ai',
              accent: 'bg-fuchsia-50 text-fuchsia-600',
            },
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-3' }, [
              h(Input, { label: 'Provider', value: ai.provider, onChange: (v) => setAi({ ...ai, provider: v }) }),
              h(Input, {
                label: 'API Key',
                value: ai.apiKey,
                onChange: (v) => setAi({ ...ai, apiKey: v }),
                placeholder: ai.apiKeyPresent ? 'key stored (leave blank to keep)' : 'api key',
              }),
              h(Input, { label: 'Model', value: ai.model, onChange: (v) => setAi({ ...ai, model: v }) }),
              h(Input, { label: 'Embeddings Model', value: ai.embeddingsModel, onChange: (v) => setAi({ ...ai, embeddingsModel: v }) }),
              h(Input, { label: 'Max Code Snippets', value: ai.maxCodeSnippets, onChange: (v) => setAi({ ...ai, maxCodeSnippets: v }) }),
            ])
          );

          const smtpCard = h(
            SectionCard,
            {
              title: 'SMTP / Email',
              description: 'Used for sending analysis reports.',
              onSave: () => smtpSaver.save(smtp),
              saving: smtpSaver.saving,
              saved: smtpSaver.saved,
              badge: smtp.passPresent ? 'password stored' : 'password missing',
              icon: 'mail',
              accent: 'bg-sky-50 text-sky-600',
            },
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-3' }, [
              h(Input, { label: 'Host', value: smtp.host, onChange: (v) => setSmtp({ ...smtp, host: v }) }),
              h(Input, { label: 'Port', value: smtp.port, onChange: (v) => setSmtp({ ...smtp, port: v }) }),
              h(Input, { label: 'User', value: smtp.user, onChange: (v) => setSmtp({ ...smtp, user: v }) }),
              h(Input, {
                label: 'Password',
                value: smtp.pass,
                onChange: (v) => setSmtp({ ...smtp, pass: v }),
                placeholder: smtp.passPresent ? 'stored (leave blank to keep)' : 'password',
                type: 'password',
              }),
              h(Input, { label: 'From', value: smtp.from, onChange: (v) => setSmtp({ ...smtp, from: v }) }),
              h(Input, {
                label: 'Default To (comma separated)',
                value: smtp.to,
                onChange: (v) => setSmtp({ ...smtp, to: v }),
              }),
            ])
          );

          const notifyCard = h(
            SectionCard,
            {
              title: 'Notifications',
              description: 'Where analysis results are delivered.',
              onSave: () => notifySaver.save(notify),
              saving: notifySaver.saving,
              saved: notifySaver.saved,
              icon: 'bell',
              accent: 'bg-amber-50 text-amber-600',
            },
            h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-3' }, [
              h(TextArea, {
                label: 'Email recipients (comma)',
                value: notify.emailList,
                onChange: (v) => setNotify({ ...notify, emailList: v }),
              }),
              h(TextArea, {
                label: 'Wablas numbers (comma)',
                value: notify.wablasNumbers,
                onChange: (v) => setNotify({ ...notify, wablasNumbers: v }),
                help: 'Use MSISDN format, e.g., 62812xxxx.',
              }),
              h(TextArea, {
                label: 'Wablas group ids (comma)',
                value: notify.wablasGroups,
                onChange: (v) => setNotify({ ...notify, wablasGroups: v }),
                help: 'Wablas group id or JID (120xxx or 120xxx@g.us).',
              }),
            ])
          );

          const testsCard = h(
            SectionCard,
            {
              title: 'Connection Tests',
              description: 'Quick health checks to verify credentials and deliverability.',
              icon: 'test',
              accent: 'bg-indigo-50 text-indigo-600',
            },
            h('div', { className: 'space-y-4' }, [
              h('div', { className: 'flex flex-col gap-2 md:flex-row md:items-center md:justify-between' }, [
                h('div', null, [h('p', { className: 'font-semibold text-sm' }, 'GitLab'), h('p', { className: 'text-xs text-slate-500' }, 'List projects from configuration')]),
                h('div', { className: 'flex items-center gap-3' }, [
                  h('span', { className: 'text-sm text-slate-600' }, gitlabTest || 'Not tested'),
                  h(
                    'button',
                    {
                      onClick: testGitlab,
                      className: 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white shadow hover:bg-slate-800',
                    },
                    'Run test'
                  ),
                ]),
              ]),
              Divider(),
              h('div', { className: 'grid gap-3 md:grid-cols-2' }, [
                h(Input, {
                  label: 'WA number / group id',
                  value: sendTarget,
                  onChange: setSendTarget,
                  help: 'For groups, use the Wablas group id or jid (e.g., 120xxx@g.us).',
                }),
                h(Input, { label: 'Message', value: sendMessage, onChange: setSendMessage }),
                h('label', { className: 'flex items-center gap-2 text-sm font-semibold text-slate-700' }, [
                  h('input', {
                    type: 'checkbox',
                    checked: sendIsGroup,
                    onChange: (e) => setSendIsGroup(e.target.checked),
                    className: 'h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500',
                  }),
                  'Send to group',
                ]),
                h('div', { className: 'flex items-center gap-3' }, [
                  h(
                    'button',
                    {
                      onClick: testWablas,
                      className: 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-500',
                    },
                    'Send test'
                  ),
                  h('span', { className: 'text-sm text-slate-600' }, wablasTest || 'Not tested'),
                ]),
              ]),
              Divider(),
              h('div', { className: 'flex flex-col gap-2 md:flex-row md:items-center md:justify-between' }, [
                h(Input, {
                  label: 'Test email recipients (comma)',
                  value: emailTest,
                  onChange: setEmailTest,
                  placeholder: 'you@example.com,team@example.com',
                }),
                h('div', { className: 'flex items-center gap-3' }, [
                  h(
                    'button',
                    {
                      onClick: testEmail,
                      className: 'rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-emerald-500',
                    },
                    'Send email'
                  ),
                  h('span', { className: 'text-sm text-slate-600' }, emailStatus || 'Not tested'),
                ]),
              ]),
            ])
          );

          const chatsCard = h(
            SectionCard,
            { title: 'Chats & Conversations', description: 'Inspect known recipients and recent tickets.', icon: 'chat', accent: 'bg-purple-50 text-purple-600' },
            h('div', { className: 'grid gap-4 lg:grid-cols-3' }, [
              h('div', { className: 'rounded-xl border border-slate-100 bg-slate-50/70 p-4' }, [
                h('div', { className: 'flex items-center justify-between mb-2' }, [
                  h('p', { className: 'text-sm font-semibold text-slate-800' }, 'Wablas contacts'),
                  h(
                    'button',
                    {
                      onClick: loadChats,
                      className: 'text-xs font-semibold text-indigo-600 hover:text-indigo-500',
                    },
                    loadingChats ? 'Loading...' : 'Refresh'
                  ),
                ]),
                h('div', { className: 'space-y-2 max-h-64 overflow-auto text-sm text-slate-700' }, [
                  (chats || []).length === 0
                    ? h('p', { className: 'text-slate-500 text-sm' }, 'No data yet.')
                    : chats.map((c, idx) =>
                        h('div', { key: idx, className: 'rounded-lg bg-white px-3 py-2 shadow-sm border border-slate-100' }, [
                          h('p', { className: 'font-semibold text-slate-800' }, c.group_id || c.phone || c.id || '(unknown)'),
                          h('p', { className: 'text-xs text-slate-500' }, c.name || c.group_name || c.subject || '(no name)'),
                          c.isGroup || c.is_group || c.type === 'group'
                            ? h('span', { className: 'mt-1 inline-flex text-[11px] rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-700' }, 'Group')
                            : null,
                        ])
                      ),
                ]),
              ]),
              h('div', { className: 'rounded-xl border border-slate-100 bg-slate-50/70 p-4' }, [
                h('div', { className: 'flex items-center justify-between mb-2' }, [
                  h('p', { className: 'text-sm font-semibold text-slate-800' }, 'Known chats (from tickets)'),
                  h(
                    'button',
                    {
                      onClick: loadKnown,
                      className: 'text-xs font-semibold text-indigo-600 hover:text-indigo-500',
                    },
                    loadingKnown ? 'Loading...' : 'Refresh'
                  ),
                ]),
                h('div', { className: 'space-y-2 max-h-64 overflow-auto text-sm text-slate-700' }, [
                  (known || []).length === 0
                    ? h('p', { className: 'text-slate-500 text-sm' }, 'No tickets yet.')
                    : known.map((c, idx) =>
                        h('div', { key: idx, className: 'rounded-lg bg-white px-3 py-2 shadow-sm border border-slate-100' }, [
                          h('p', { className: 'font-semibold text-slate-800' }, c.id),
                          c.name ? h('p', { className: 'text-xs text-slate-500' }, c.name) : null,
                        ])
                      ),
                ]),
              ]),
              h('div', { className: 'rounded-xl border border-slate-100 bg-slate-50/70 p-4' }, [
                h('div', { className: 'flex items-center justify-between mb-2' }, [
                  h('p', { className: 'text-sm font-semibold text-slate-800' }, 'Recent conversations'),
                  h(
                    'button',
                    {
                      onClick: loadConversations,
                      className: 'text-xs font-semibold text-indigo-600 hover:text-indigo-500',
                    },
                    loadingConv ? 'Loading...' : 'Refresh'
                  ),
                ]),
                h('div', { className: 'space-y-2 max-h-64 overflow-auto text-sm text-slate-700' }, [
                  (conversations || []).length === 0
                    ? h('p', { className: 'text-slate-500 text-sm' }, 'No rows yet.')
                    : conversations.map((c) =>
                        h('div', { key: c.id, className: 'rounded-lg bg-white px-3 py-2 shadow-sm border border-slate-100' }, [
                          h('p', { className: 'font-semibold text-slate-800' }, 'Ticket #' + c.id),
                          h('p', { className: 'text-xs text-slate-500' }, 'Group: ' + (c.whatsappGroupId || '—')),
                          h('p', { className: 'text-xs text-slate-500' }, 'Sender: ' + (c.sender || '—')),
                          c.whatsappMessageId ? h('p', { className: 'text-[11px] text-slate-400' }, 'Msg ID: ' + c.whatsappMessageId) : null,
                        ])
                      ),
                ]),
              ]),
            ])
          );

          return h('div', { className: 'max-w-6xl mx-auto px-4 py-8 space-y-6' }, [
            hero,
            h('div', { className: 'grid gap-4 md:grid-cols-3' }, [
              h(Stat, {
                label: 'GitLab projects',
                value:
                  (gitlab.projectPaths || '')
                    .split(/[\\n,]/)
                    .map((x) => x.trim())
                    .filter(Boolean)
                    .join(' • ')
                    .slice(0, 50) || 'Not set',
                icon: 'gitlab',
              }),
              h(Stat, { label: 'Wablas base', value: wablas.baseUrl || 'Not set', icon: 'whatsapp' }),
              h(Stat, { label: 'Email from', value: smtp.from || 'Not set', icon: 'mail' }),
            ]),
            h('div', { className: 'grid gap-4 lg:grid-cols-2' }, [gitlabCard, wablasCard]),
            h('div', { className: 'grid gap-4 lg:grid-cols-2' }, [aiCard, smtpCard]),
            notifyCard,
            testsCard,
            chatsCard,
          ]);
        }

        ReactDOM.createRoot(document.getElementById('root')).render(h(App));
      </script>
    </body>
  </html>`;
}
