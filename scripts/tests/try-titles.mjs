// Load new titles on the local server (npx wrangler dev --local --port 8787),
// record missing files, outside requests and errors, click to start, and save
// a screenshot of each. HOST=breakroom.test loads them from a non-localhost
// name, so site locks that only allow localhost show up as redirects. Usage: node scripts/tests/try-titles.mjs <outdir> <slug|flash:slug>...
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [out, ...items] = process.argv.slice(2);
const b = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'], extraPrefsFirefox: { 'media.volume_scale': '0.0', 'network.dns.localDomains': 'breakroom.test' } });
const HOST = process.env.HOST || 'localhost';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const res = {};
for (const it of items) {
  const [kind, slug] = it.includes(':') ? it.split(':') : ['apps', it];
  const url = kind === 'flash' ? `http://${HOST}:8787/flash/index.html?swf=${slug}.swf` : `http://${HOST}:8787/apps/${slug}/`;
  const p = await b.newPage(); await p.setViewport({ width: 960, height: 600 });
  const miss = new Set(), ext = new Set(), errs = [];
  p.on('response', (r) => { const u = new URL(r.url()); if (u.hostname === HOST && r.status() >= 400) miss.add(u.pathname); });
  p.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== HOST) ext.add(u.hostname); });
  p.on('pageerror', (e) => errs.push(String(e.message || e).slice(0, 140)));
  try { await p.goto(url, { waitUntil: 'load', timeout: 45000 }); } catch (e) { errs.push('load: ' + e.message.slice(0, 80)); }
  await wait(Number(process.env.WAIT || 10000)); await p.mouse.click(480, 300); await wait(5000);
  try { await p.screenshot({ path: `${out}/${slug}.png` }); } catch {}
  res[slug] = { endedAt: p.url().replace(/^https?:\/\/[^/]+/, (m) => (m.includes(HOST) ? '' : m)), missing: [...miss].filter((x) => !x.endsWith('favicon.ico')), outside: [...ext], errors: errs.slice(0, 3) };
  console.log(slug, JSON.stringify(res[slug]).slice(0, 400));
  await p.close();
}
fs.writeFileSync(`${out}/results.json`, JSON.stringify(res, null, 1));
await b.close();
