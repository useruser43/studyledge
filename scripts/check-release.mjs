// Safety gate before any push (used by the weekly briefing task, and handy by hand).
//   node scripts/check-release.mjs            build, then check
//   node scripts/check-release.mjs --no-build check the existing dist/
// Exits 0 when everything passes, 1 otherwise.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const room = fs.readFileSync(path.join(root, 'src/data/room.ts'), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const problems = [];
const MAX = 25 * 1024 * 1024;
const BANNED = /\b(game|games|gaming|gamer|play|plays|played|playing|player|players)\b/i;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(dist, p);
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z#0-9]+;/gi, ' ');

// 1. Build.
if (!process.argv.includes('--no-build')) {
  try { execSync('npm run build', { cwd: root, stdio: 'pipe' }); }
  catch (e) { problems.push('build failed: ' + String(e.stdout || e.message).split('\n').slice(-5).join(' ')); }
}

if (fs.existsSync(dist)) {
  const files = walk(dist);
  const textual = files.filter((f) => /\.(html|xml|txt|js|css|json)$/i.test(f));
  // Our own pages: everything except the imported titles and the Flash files.
  const ours = textual.filter((f) => !/^(apps|flash)\//.test(rel(f)));
  const isRoom = (f) => rel(f).startsWith(room + '/');

  // 2. Leak check: nothing outside the room may reveal it or call the API.
  for (const f of ours.filter((f) => !isRoom(f))) {
    const t = fs.readFileSync(f, 'utf8');
    if (t.includes(room)) problems.push(`leak: room address in ${rel(f)}`);
    if (/Break Room/i.test(t)) problems.push(`leak: "Break Room" in ${rel(f)}`);
    if (t.includes('/break/')) problems.push(`leak: /break/ in ${rel(f)}`);
    if (f.endsWith('.html') && t.includes('/api/')) problems.push(`leak: /api/ on public page ${rel(f)}`);
  }

  // Ads (Monetag) belong on Break Room pages only, and Adsterra's nowhere.
  for (const f of ours) {
    if (rel(f) === 'sw.js') continue; // Monetag's verification file; Break Room pages block it from starting
    const m = fs.readFileSync(f, 'utf8').match(isRoom(f) ? /bauval\.org|adsterra/i : /bauval\.org|adsterra|n6wxm\.com|nap5k\.com|uplcm\.com/i);
    if (m) problems.push(`ad code: "${m[0]}" in ${rel(f)}`);
  }

  // 3. Wording: visible text of our pages, plus every title name, slug and description.
  for (const f of ours.filter((f) => f.endsWith('.html'))) {
    const m = visibleText(fs.readFileSync(f, 'utf8')).match(BANNED);
    if (m) problems.push(`wording: "${m[0]}" on ${rel(f)}`);
  }
  for (const dir of fs.readdirSync(path.join(dist, room), { withFileTypes: true }).filter((d) => d.isDirectory())) {
    if (BANNED.test(dir.name.replace(/-/g, ' '))) problems.push(`wording: slug ${dir.name}`);
    if (!fs.existsSync(path.join(root, 'public', 'icons', dir.name + '.webp'))) problems.push(`no icon: public/icons/${dir.name}.webp (run scripts/make-icons.py)`);
  }
} else {
  problems.push('no dist/ folder');
}
for (const f of ['src/data/flash-games.ts', 'src/data/html-titles.ts']) {
  for (const line of fs.readFileSync(path.join(root, f), 'utf8').split('\n')) {
    const row = line.match(/^\s*\[\s*(['"])(.*?)\1\s*,\s*(['"])(.*?)\3\s*,\s*(['"])(.*?)\5\s*,\s*(['"])(.*?)\7/);
    if (row && BANNED.test(`${row[2].replace(/-/g, ' ')} ${row[4]} ${row[8]}`)) problems.push(`wording: ${f} row ${row[2]}`);
  }
}

// 4. Cloudflare's 25 MiB per-file limit.
for (const f of walk(path.join(root, 'public'))) {
  if (fs.statSync(f).size > MAX) problems.push(`too big (>25 MiB): ${path.relative(root, f)}`);
}

// 5. Every HTML5 title in R2 storage has our helper (lag + fullscreen fix,
// 2026-12-15; added by scripts/clean-html-title.py). Checked against the local
// copy in ~/Documents/studyledge-files, which is what gets uploaded.
{
  const files = path.join(process.env.HOME ?? '', 'Documents/studyledge-files/apps');
  const stored = fs.readFileSync(path.join(root, 'src/data/storage.ts'), 'utf8').match(/'([a-z0-9-]+)'/g).map((q) => q.slice(1, -1));
  const html = fs.readFileSync(path.join(root, 'src/data/html-titles.ts'), 'utf8');
  if (fs.existsSync(files)) {
    for (const slug of stored.filter((s) => html.includes(`['${s}',`))) {
      const f = path.join(files, slug, 'index.html');
      if (!fs.existsSync(f)) problems.push(`title files missing locally: ${slug}`);
      else if (!fs.readFileSync(f, 'utf8').includes('data-sl-shim')) problems.push(`title without the StudyLedge helper (run scripts/clean-html-title.py): ${slug}`);
    }
  } else console.log('check-release: note: ~/Documents/studyledge-files not here, title helper check skipped');
}

if (problems.length) {
  console.log(`check-release: FAILED (${problems.length})`);
  for (const p of problems.slice(0, 50)) console.log(' - ' + p);
  process.exit(1);
}
console.log('check-release: all checks passed (build, leak, ad placement, wording, icons, file sizes, title helper)');
