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
  push('gitlab', 'gitlab_group_id', gitlab.groupId);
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
    const projects = await gitlabService.listGroupProjects();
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
  return `
  <html>
    <head>
      <title>ATS Setup Dashboard</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 24px; background: #f8f9fb; }
        .card { background: white; padding: 16px; margin-bottom: 16px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
        h2 { margin-top: 0; }
        label { display: block; margin: 8px 0 4px; font-weight: 600; }
        input, textarea { width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; }
        button { padding: 10px 16px; border: none; background: #1f74ff; color: white; border-radius: 4px; cursor: pointer; font-weight: 700; }
        button:hover { background: #0f5adb; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
        .muted { color: #666; font-size: 12px; }
        .pill { display: inline-block; padding: 2px 8px; background: #eef2ff; border-radius: 999px; font-size: 12px; margin-left: 6px; }
      </style>
    </head>
    <body>
      <h1>Automated Ticketing System - Setup Dashboard</h1>
      <p class="muted">Adjust connectors without redeploy. Env vars remain the base; saved values override at runtime.</p>

      <div class="grid">
        ${sectionCard('GitLab', 'gitlab', [
          field('Base URL', 'baseUrl', cfg.gitlab.baseUrl),
          field('Group ID/Path', 'groupId', cfg.gitlab.groupId),
          field('Access Token', 'token', mask(cfg.gitlab.token)),
          field('Default Branch', 'defaultBranch', cfg.gitlab.defaultBranch),
        ])}

        ${sectionCard('WhatsApp (Wablas)', 'wablas', [
          field('Wablas Base URL', 'baseUrl', cfg.wablas.baseUrl),
          field('Wablas Token', 'token', mask(cfg.wablas.token)),
          field('Wablas Device ID', 'deviceId', cfg.wablas.deviceId || ''),
          field('Wablas Secret Key', 'secretKey', mask(cfg.wablas.secretKey || '')),
          field('Expected Group ID (optional)', 'expectedGroupId', cfg.wablas.expectedGroupId || ''),
        ])}

        ${sectionCard('AI Model', 'ai', [
          field('Provider', 'provider', cfg.ai.provider),
          field('API Key', 'apiKey', mask(cfg.ai.apiKey || '')),
          field('Model', 'model', cfg.ai.model),
          field('Embeddings Model', 'embeddingsModel', cfg.ai.embeddingsModel),
          field('Max Code Snippets', 'maxCodeSnippets', String(cfg.ai.maxCodeSnippets)),
        ])}

        ${sectionCard('SMTP / Email', 'smtp', [
          field('Host', 'host', cfg.smtp.host),
          field('Port', 'port', String(cfg.smtp.port)),
          field('User', 'user', cfg.smtp.user),
          field('Password', 'pass', mask(cfg.smtp.pass)),
          field('From', 'from', cfg.smtp.from),
          field('To (comma)', 'to', cfg.smtp.to.join(', ')),
        ])}
      </div>

      <div class="card">
        <h2>Notifications</h2>
        <form id="form-notify" onsubmit="event.preventDefault(); submitSection('notify')">
          ${field('Email Recipients (comma)', 'emailList', cfg.notify.emailList.join(', '))}
          ${field('Wablas Receivers - Numbers (comma)', 'wablasNumbers', cfg.notify.wablasNumbers?.join(', ') || '')}
          ${field('Wablas Receivers - Groups (comma, use @g.us if needed)', 'wablasGroups', cfg.notify.wablasGroups?.join(', ') || '')}
          <button type="submit">Save Notifications</button>
        </form>
      </div>

      <div class="card">
        <h2>Database</h2>
        <p class="muted">Connected via DATABASE_URL environment variable. Change requires restart.</p>
      </div>

      <div class="card">
        <h2>Connection Tests</h2>
        <button onclick="testGitlab()">Test GitLab</button>
        <div style="margin-top:12px;">
          <input id="test-wablas-target" placeholder="Wablas group ID/number" />
          <button onclick="testWablas()">Test Send WA</button>
        </div>
        <div style="margin-top:12px;">
          <input id="test-wablas-number" placeholder="Number (e.g., 62812xxxx)" />
          <button onclick="testWablasNumber()">Send to Number</button>
        </div>
        <div style="margin-top:12px;">
          <input id="test-wablas-group" placeholder="Group ID (e.g., 12036... or 12036...@g.us)" />
          <button onclick="testWablasGroup()">Send to Group</button>
        </div>
        <div style="margin-top:12px;">
          <input id="test-email-to" placeholder="test@example.com,other@example.com" />
          <button onclick="testEmail()">Test Send Email</button>
        </div>
        <div style="margin-top:12px;">
          <button onclick="loadWablasChats()">List WA Chats/Groups</button>
          <div id="wablas-chats" style="margin-top:8px; max-height:200px; overflow:auto; font-size:13px; background:#f4f6f8; padding:8px; border-radius:6px;"></div>
        </div>
        <div style="margin-top:12px;">
          <button onclick="loadKnownChats()">List Known Chats (from tickets)</button>
          <div id="known-chats" style="margin-top:8px; max-height:200px; overflow:auto; font-size:13px; background:#f4f6f8; padding:8px; border-radius:6px;"></div>
        </div>
        <div style="margin-top:12px;">
          <button onclick="loadConversations()">List Recent Conversations</button>
          <div id="conversations" style="margin-top:8px; max-height:200px; overflow:auto; font-size:13px; background:#f4f6f8; padding:8px; border-radius:6px;"></div>
        </div>
      </div>

      <script>
        async function submitSection(section) {
          const form = document.getElementById('form-' + section);
          const data = Object.fromEntries(new FormData(form).entries());
          Object.keys(data).forEach(k => { if (data[k] === '') delete data[k]; });
          const payload = { [section]: data };
          const res = await fetch('/dashboard/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (res.ok) alert('Saved ' + section + ' config');
          else alert('Failed to save');
        }

        async function testGitlab() {
          const res = await fetch('/dashboard/api/test/gitlab', { method: 'POST' });
          const data = await res.json();
          alert(res.ok ? 'GitLab OK. Projects: ' + data.projectCount + (data.sample ? (' sample: ' + data.sample) : '') : 'GitLab failed: ' + data.error);
        }

        async function testWablas() {
          const target = document.getElementById('test-wablas-target').value;
          if (!target) return alert('Enter target group ID/number');
          const res = await fetch('/dashboard/api/test/wablas-send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target })
          });
          const data = await res.json();
          alert(res.ok ? 'Wablas send OK' : 'Wablas send failed: ' + data.error + (data.status ? ' (' + data.status + ')' : ''));
        }

        async function testWablasNumber() {
          const target = document.getElementById('test-wablas-number').value;
          if (!target) return alert('Enter number');
          const res = await fetch('/dashboard/api/test/wablas-send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target, isGroup: false })
          });
          const data = await res.json();
          alert(res.ok ? 'Wablas send OK' : 'Wablas send failed: ' + data.error + (data.status ? ' (' + data.status + ')' : ''));
        }

        async function testWablasGroup() {
          const target = document.getElementById('test-wablas-group').value;
          if (!target) return alert('Enter group id');
          const res = await fetch('/dashboard/api/test/wablas-send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target, isGroup: true })
          });
          const data = await res.json();
          alert(res.ok ? 'Wablas send OK' : 'Wablas send failed: ' + data.error + (data.status ? ' (' + data.status + ')' : ''));
        }

        async function testEmail() {
          const to = document.getElementById('test-email-to').value;
          if (!to) return alert('Enter at least one email');
          const res = await fetch('/dashboard/api/test/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to })
          });
          const data = await res.json();
          alert(res.ok ? 'Email sent' : 'Email failed: ' + data.error);
        }

        async function loadWablasChats() {
          const box = document.getElementById('wablas-chats');
          box.innerText = 'Loading...';
          const res = await fetch('/dashboard/api/wablas/chats');
          const data = await res.json();
          if (!res.ok || !data.ok) {
            box.innerText = 'Failed: ' + (data.error || res.status);
            return;
          }
          const list = [];
          const entries = data.data?.data || data.data?.contacts || data.data || [];
          for (const item of entries) {
            const id = item.group_id || item.phone || item.id || item.jid || '';
            const name = item.name || item.group_name || item.title || item.subject || '';
            const isGroup = item.isGroup || item.is_group || item.type === 'group';
            const entry = (id || '(no id)') + ' — ' + (name || '(no name)') + (isGroup ? ' [group]' : '');
            list.push(entry);
          }
          box.innerHTML = list.length ? list.map((x) => '<div>' + x + '</div>').join('') : 'No chats found';
        }

        async function loadKnownChats() {
          const box = document.getElementById('known-chats');
          box.innerText = 'Loading...';
          const res = await fetch('/dashboard/api/wablas/known');
          const data = await res.json();
          if (!res.ok || !data.ok) {
            box.innerText = 'Failed: ' + (data.error || res.status);
            return;
          }
          const list = (data.data || []).map((i) => '<div>' + i.id + (i.name ? ' — ' + i.name : '') + '</div>');
          box.innerHTML = list.length ? list.join('') : 'No known chats (yet). Trigger tickets to populate.';
        }

        async function loadConversations() {
          const box = document.getElementById('conversations');
          box.innerText = 'Loading...';
          const res = await fetch('/dashboard/api/wablas/conversations');
          const data = await res.json();
          if (!res.ok || !data.ok) {
            box.innerText = 'Failed: ' + (data.error || res.status);
            return;
          }
          const list = (data.data || []).map((i) => {
            const id = i.id;
            const group = i.whatsappGroupId || '(no group)';
            const sender = i.sender || '(no sender)';
            const msg = i.whatsappMessageId || '';
            return '<div>Ticket #' + id + ' — group:' + group + ' — sender:' + sender + (msg ? ' — msgId:' + msg : '') + '</div>';
          });
          box.innerHTML = list.length ? list.join('') : 'No conversations yet.';
        }
      </script>
    </body>
  </html>
  `;
}

function sectionCard(title: string, section: string, fields: string[]) {
  return `<div class="card">
    <h2>${title}</h2>
    <form id="form-${section}" onsubmit="event.preventDefault(); submitSection('${section}')">
      ${fields.join('')}
      <button type="submit">Save ${title}</button>
    </form>
  </div>`;
}

function field(label: string, name: string, value: string) {
  return `<label>${label}</label><input name="${name}" value="${value || ''}" />`;
}

function mask(str?: string) {
  if (!str) return '';
  if (str.length <= 4) return '****';
  return `${str.slice(0, 2)}****${str.slice(-2)}`;
}
