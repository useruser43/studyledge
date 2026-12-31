// Small safety checks in a real browser; nothing reaches the internet (every
// request is answered here or blocked). Needs a fresh build in dist/.
//   node scripts/tests/guards.mjs [http://localhost:8787]
// - http:// moves to https://
// - with a local Worker given: "/" can be typed in the request box
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [B] = process.argv.slice(2);
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ROOM = read('src/data/room.ts').match(/room = '([0-9a-f]+)'/)[1];
let failed = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + i}`); if (!c) failed++; };
const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const html = (body) => ({ status: 200, contentType: 'text/html; charset=utf-8', body });

{
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (r) => (/^https?:\/\/studyledge\.com\/(\?x=1)?$/.test(r.url()) ? r.respond(html(read('dist/index.html'))) : r.abort()));
  await page.goto('http://studyledge.com/?x=1', { waitUntil: 'load' }).catch(() => {});
  const moved = await page.waitForFunction(() => location.href === 'https://studyledge.com/?x=1', { timeout: 10000 }).then(() => true, async () => false);
  ok('http moves to https', moved, page.url());
  await page.close();
}
if (B) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(B) ? r.continue() : r.abort()));
  await page.goto(`${B}/${ROOM}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => !document.querySelector('[data-request]').hidden, { timeout: 15000 });
  await page.focus('[data-request-name]');
  await page.keyboard.type('a/b');
  ok('"/" can be typed in the request box', (await page.$eval('[data-request-name]', (e) => e.value)) === 'a/b');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  ok('"/" still jumps to search', await page.evaluate(() => document.activeElement.matches('[data-search]')));
}
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
