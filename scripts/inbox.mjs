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
lines.push(
  '## Handling', '',
  '- Request added or not wanted: `POST /api/x/resolve {q: <key>, action: added | dismissed}`',
  '- Report fixed: `POST /api/x/resolve {s: <slug>, action: fixed | hidden | dismissed}`',
  '- ⚠ broken = 3+ people on 3+ networks in 14 days.', '',
  `Request keys: ${requests.map((r) => '`' + r.key + '`').join(', ') || 'none'}`, '',
);

const md = lines.join('\n');
if (out) { fs.writeFileSync(out, md); console.log(`wrote ${out}: ${requests.length} requests, ${reports.length} reports`); }
else console.log(md);
