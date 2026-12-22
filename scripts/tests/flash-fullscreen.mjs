// Fullscreen check for Flash titles: opens each title page, saves a picture at
// normal size, presses the real Fullscreen button and saves another.
// Usage: npx astro preview --port 4329 &   node scripts/tests/flash-fullscreen.mjs <outdir> <slug> [slug ...]
// OLD_VIEWER=<file> serves that file as flash/viewer.js (to compare before/after).
// BASE=https://studyledge.com checks the live site. Outside requests and the
// API are blocked either way.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const [out, ...slugs] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:4329';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const room = fs.readFileSync(path.join(root, 'src/data/room.ts'), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const old = process.env.OLD_VIEWER && fs.readFileSync(process.env.OLD_VIEWER, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'],
  env: { ...process.env, MOZ_HEADLESS_WIDTH: '1600', MOZ_HEADLESS_HEIGHT: '900' },
  extraPrefsFirefox: { 'media.volume_scale': '0.0', 'full-screen-api.warning.timeout': 0, 'full-screen-api.transition-duration.enter': '0 0' },
});
for (const slug of slugs) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (old && u.pathname === '/flash/viewer.js') return r.respond({ status: 200, contentType: 'text/javascript', body: old });
    if (u.protocol === 'data:' || u.protocol === 'blob:') return r.continue();
    return u.origin === new URL(base).origin && !u.pathname.startsWith('/api/') ? r.continue() : r.abort();
  });
  await page.goto(`${base}/${room}/${slug}/`, { waitUntil: 'load' });
  await wait(Number(process.env.WAIT || 9000));
  const frame = await page.$('[data-frame]');
  await frame.screenshot({ path: `${out}/${slug}-normal.png` });
  await page.setViewport(null);
  await page.click('[data-fullscreen]');
  await wait(2500);
  const size = await page.evaluate(() => {
    const f = document.querySelector('[data-frame]');
    return { fullscreen: !!document.fullscreenElement, frame: [f.clientWidth, f.clientHeight], screen: [innerWidth, innerHeight] };
  });
  await page.screenshot({ path: `${out}/${slug}-full.png` });
  console.log(slug, JSON.stringify(size));
  await page.close();
}
await browser.close();
