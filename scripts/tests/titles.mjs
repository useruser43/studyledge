import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
// The secret room's address, read from src/data/room.ts.
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const ROOT = process.argv[2], B = 'http://localhost:8088/studyledge';
const slugs = process.argv[3] ? process.argv[3].split(",") : fs.readdirSync(`${ROOT}/studyledge/${ROOM}`).filter((s) => s !== "index.html");
const b = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true });
const res = {}, blockedExternal = new Map(), bad = [];
async function run(slug) {
  const p = await b.newPage(); const msgs = [];
  p.on('console', (m) => msgs.push(m.text()));
  p.on('pageerror', (e) => msgs.push('EXC ' + e.message));
  await p.goto(`${B}/${ROOM}/${slug}/`, { waitUntil: 'load', timeout: 60000 });
  let st = 'none';
  for (let i = 0; i < 24 && !st.includes('loaded'); i++) {
    await new Promise((r) => setTimeout(r, 500));
    st = await p.$eval('iframe', (f) => { const r = f.contentDocument?.querySelector('ruffle-player'); return r ? (r.metadata ? 'loaded' : 'waiting') : (f.contentDocument?.querySelector('.error')?.textContent || 'none'); }).catch((e) => 'err');
  }
  await new Promise((r) => setTimeout(r, 2500));   // let titles try their network calls
  for (const m of msgs) {
    const csp = /Content-Security-Policy|Content Security Policy/i.test(m);
    if (csp) {
      const u = (m.match(/\((https?:[^)\s]+|[a-z-]+:)\)|“(https?:[^”]+)”|(https?:\/\/[^\s"”)]+)/) || []).slice(1).find(Boolean) || m.slice(0, 140);
      if (/^https?:\/\/localhost:8088\//.test(u)) bad.push(`${slug}: own resource blocked: ${m.slice(0, 200)}`);
      else { const h = (u.match(/https?:\/\/([^/]+)/) || [, u])[1]; blockedExternal.set(h, (blockedExternal.get(h) || 0) + 1); }
    } else if (/HttpNotOk\("Got File not found", 404/.test(m)) bad.push(`${slug}: MISSING FILE ${(m.match(/of "([^"]+)"/)||[])[1]}`);
    else if (/^EXC|panic|Serious error/i.test(m) && !/Cross-Origin Request Blocked|NetworkError/i.test(m)) bad.push(`${slug}: ${m.slice(0, 200)}`);
  }
  console.log("DONE", slug, st);
  res[slug] = st; await p.close();
}
const q = [...slugs];
await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await run(q.shift()).catch((e) => bad.push(`${'?'}: ${e.message}`)); }));
await b.close();
const notLoaded = Object.entries(res).filter(([, v]) => v !== 'loaded');
console.log('titles tested:', Object.keys(res).length, '| loaded OK:', Object.keys(res).length - notLoaded.length);
console.log('not loaded:', notLoaded);
console.log('outside addresses blocked by the lockdown:', [...blockedExternal].sort((a, b) => b[1] - a[1]).slice(0, 15));
console.log('other problems:', bad.length); [...new Set(bad)].slice(0, 30).forEach((x) => console.log(' -', x));
