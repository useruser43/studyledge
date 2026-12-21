// Pulls open title requests and problem reports from the live stats Worker
// (GET /api/x, admin) and writes them as a Markdown list.
//   node scripts/inbox.mjs                 → prints the list
//   node scripts/inbox.mjs <file.md>       → writes it to that file (e.g. the vault's Inbox note)
// The admin key is read from ~/.config/studyledge/admin-key (never stored in the repo),
// or from ADMIN_KEY. API_BASE overrides the address (default https://studyledge.com).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = process.env.API_BASE ?? 'https://studyledge.com';
const key = process.env.ADMIN_KEY ?? fs.readFileSync(path.join(os.homedir(), '.config/studyledge/admin-key'), 'utf8').trim();
const out = process.argv[2];

const res = await fetch(`${base}/api/x`, { headers: { Authorization: `Bearer ${key}` } });
if (!res.ok) { console.error(`stats API answered ${res.status}`); process.exit(1); }
const x = await res.json();

// Visitors typed these words: keep them plain text in the note.
const plain = (t) => String(t).replace(/[\u0000-\u001f<>`[\]|#*_\\]/g, ' ').replace(/\s+/g, ' ').trim();
const day = (iso) => String(iso).slice(0, 10);
const requests = x.requests ?? [];
const reports = x.reports ?? [];
const broken = new Set(x.broken ?? []);

const lines = [
  '---', 'title: Inbox', 'tags:', '  - break-room', '---', '',
  '# Inbox: requests and reports', '',
  `Pulled ${x.generated.slice(0, 16).replace('T', ' ')} UTC by \`node scripts/inbox.mjs\`. Only open items; handled ones drop off.`, '',
  `## Title requests (${requests.length})`, '',
];
if (!requests.length) lines.push('None yet.', '');
else {
  lines.push('| Title | People | Notes | First | Last |', '|---|---|---|---|---|');
  for (const r of requests)
    lines.push(`| ${r.names.map(plain).join(' / ')} | ${r.people} | ${r.notes.map(plain).join('; ') || ' '} | ${day(r.first)} | ${day(r.last)} |`);
  lines.push('');
}
lines.push(`## Problem reports (${reports.length})`, '');
if (!reports.length) lines.push('None.', '');
else {
  lines.push('| Title | People | Last 14 days | Notes | First | Last |', '|---|---|---|---|---|---|');
  for (const r of reports)
    lines.push(`| ${r.slug}${broken.has(r.slug) ? ' ⚠ broken' : ''} | ${r.reporters} | ${r.recentReporters} | ${r.notes.map(plain).join('; ') || ' '} | ${day(r.first)} | ${day(r.last)} |`);
  lines.push('');
}
// Friend room reports: the room's recent messages at the time of the report.
// Visitors typed these, so they stay plain text, quoted.
const chats = x.chatReports ?? [];
lines.push(`## Friend room reports (${chats.length})`, '');
if (!chats.length) lines.push('None.', '');
for (const c of chats) {
  lines.push(`### Room ${c.code}: reported by ${c.reporters.map(plain).join(', ')} (${c.last.slice(0, 16).replace('T', ' ')} UTC)`, '');
  if (!c.lines.length) lines.push('> (no messages yet)');
  for (const l of c.lines) lines.push(`> **${plain(l.from)}** ${plain(l.m)}  `);
  lines.push('');
}
// Drillion answers people think should count (add them to scripts/drillion/lists).
const missed = x.missed ?? [];
lines.push(`## Drillion: should these count? (${missed.length})`, '');
if (!missed.length) lines.push('None.', '');
else lines.push('| Prompt | Answer | People |', '|---|---|---|', ...missed.map((m) => `| ${plain(m.prompt)} | ${plain(m.word)} | ${m.people} |`), '');
lines.push(
  '## Handling', '',
  '- Room handled: `POST /api/x/resolve {c: <code>, action: closed | dismissed}` (closed ends the room for everyone)',
  '- Request added or not wanted: `POST /api/x/resolve {q: <key>, action: added | dismissed}`',
  '- Report fixed: `POST /api/x/resolve {s: <slug>, action: fixed | hidden | dismissed}`',
  '- Drillion answer handled: `POST /api/x/resolve {p: <prompt>, m: <answer>, action: added | dismissed}`',
  '- ⚠ broken = 3+ people on 3+ networks in 14 days.', '',
  `Request keys: ${requests.map((r) => '`' + r.key + '`').join(', ') || 'none'}`, '',
);

const md = lines.join('\n');
if (out) { fs.writeFileSync(out, md); console.log(`wrote ${out}: ${requests.length} requests, ${reports.length} reports, ${chats.length} room reports, ${missed.length} Drillion answers`); }
else console.log(md);
