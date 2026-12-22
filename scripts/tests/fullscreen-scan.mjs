// Fullscreen check for every HTML5 title (added 2026-12-15).
// Loads each title from ~/Documents/studyledge-files/apps in a frame at normal
// size, makes the frame screen-sized (what Fullscreen does), and reads what
// the StudyLedge helper inside the title reports:
//   ok      the title followed the new size
//   scale   it didn't (sizes itself once at load); the title page zooms it instead
//   silent  no drawing area found / no report (DOM titles, or it didn't start)
//   NO HELPER  index.html is missing the helper: run scripts/clean-html-title.py
// Usage: node scripts/tests/fullscreen-scan.mjs [slug ...]
// Blocks every request that isn't to the local file server.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.join(os.homedir(), 'Documents/studyledge-files');
const PORT = 8791;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.data': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/__wrap.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><body style="margin:0;background:#000"><iframe id="f" style="border:0;width:900px;height:506px" allow="autoplay; fullscreen"></iframe>
<script>window.reports=[];addEventListener('message',e=>{if(e.data&&e.data.slFit)reports.push(e.data)});</script>`);
    return;
  }
  const file = path.join(ROOT, path.normalize(u).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

const slugs = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(path.join(ROOT, 'apps')).filter((d) => fs.existsSync(path.join(ROOT, 'apps', d, 'index.html'))).sort();
const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
await page.setRequestInterception(true);
page.on('request', (r) => (r.url().startsWith(`http://localhost:${PORT}/`) || r.url().startsWith('data:') || r.url().startsWith('blob:') ? r.continue() : r.abort()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {};
for (const slug of slugs) {
  const html = fs.readFileSync(path.join(ROOT, 'apps', slug, 'index.html'), 'utf8');
  if (!html.includes('data-sl-shim')) { results[slug] = 'NO HELPER'; console.log(slug.padEnd(32), 'NO HELPER'); continue; }
  try {
    await page.goto(`http://localhost:${PORT}/__wrap.html`, { waitUntil: 'load' });
    await page.evaluate((s) => { document.getElementById('f').src = `/apps/${s}/index.html`; }, slug);
    await wait(9000);
    await page.evaluate(() => { reports = []; Object.assign(document.getElementById('f').style, { width: '1600px', height: '900px' }); });
    await wait(2500);
    const last = await page.evaluate(() => reports.at(-1));
    results[slug] = last ? last.slFit : 'silent';
  } catch (e) { results[slug] = 'error ' + String(e.message).slice(0, 60); }
  console.log(slug.padEnd(32), results[slug]);
}
await browser.close();
server.close();
const count = {};
for (const v of Object.values(results)) count[v] = (count[v] ?? 0) + 1;
console.log('\n', count);
if (Object.values(results).includes('NO HELPER')) process.exit(1);
