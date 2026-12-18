// The Social Bar must never be on a page with a friend room open.
//   local Worker as in api.mjs, then: node scripts/tests/social-room.mjs http://localhost:8787
// The page is served with the test address allowed for the Social Bar only, and
// its script is replaced by a stand-in. All other outside requests are blocked.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [B] = process.argv.slice(2);
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const UNIT = fs.readFileSync(new URL('../../src/data/site.ts', import.meta.url), 'utf8').match(/socialBar: '([^']+)'/)[1];
let failed = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + i}`); if (!c) failed++; };
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
let patched = 0;
async function visitor() {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', async (r) => {
    const u = r.url();
    if (u === UNIT) return r.respond({ status: 200, contentType: 'text/javascript', body: 'window.__adRan = true;' });
    if (u.startsWith(`${B}/${ROOM}/`) && r.isNavigationRequest() && r.frame() === page.mainFrame()) {
      const html = (await (await fetch(u)).text()).replace(/const hosts = \["studyledge\.com"/, () => { patched++; return 'const hosts = ["localhost"'; });
      return r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    return u.startsWith(B) || u.startsWith(B.replace('http', 'ws')) ? r.continue() : r.abort();
  });
  return page;
}
const go = async (p, path) => { await p.goto(`${B}/${ROOM}/${path}`, { waitUntil: 'load' }); await p.waitForSelector('.friends-btn', { timeout: 20000 }); };
const ad = (p) => p.evaluate((u) => !!window.__adRan || !!window.__slSocialBar || !!document.querySelector(`script[src="${u}"]`), UNIT);
const adRan = (p) => p.waitForFunction(() => window.__adRan === true, { timeout: 10000 }).then(() => true, () => false);
// Asks again after errors: the page reloads while we wait.
const inRoom = async (p) => {
  for (const end = Date.now() + 20000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const yes = await p.evaluate(() => { const r = document.querySelector('[data-f-room]'); return !!r && !r.hidden && r.getClientRects().length > 0 && /\(you\)/.test(document.querySelector('[data-f-people]').textContent); }).catch(() => false);
    if (yes) return true;
  }
  return false;
};

const a = await visitor();
await go(a, 'slope/');
ok('ad without a room', await adRan(a));
await a.click('.friends-btn');
ok('reload notice shown', await a.$eval('[data-f-reload]', (e) => !e.hidden));
await a.type('[data-f-name]', 'Sam');
await a.click('[data-f-new]');
ok('start: in the room, panel open', await inRoom(a));
ok('start: no ad', !(await ad(a)));
const code = await a.$eval('[data-f-codeval]', (e) => e.textContent);

const b = await visitor();
await go(b, '');
ok('ad on the shelf without a room', await adRan(b));
await b.click('.friends-btn');
await b.type('[data-f-name]', 'Ana');
await b.type('[data-f-code]', code);
await b.click('[data-f-join]');
ok('join from the shelf: in the room', await inRoom(b));
ok('join from the shelf: no ad', !(await ad(b)));

await a.type('[data-f-msg]', 'hello there');
await a.keyboard.press('Enter');
ok('chat works', await b.waitForFunction(() => /hello there/.test(document.querySelector('[data-f-log]').textContent), { timeout: 10000 }).then(() => true, () => false));

await go(a, 'bloxorz/');
await a.waitForFunction(() => /\(you\)/.test(document.querySelector('[data-f-people]').textContent), { timeout: 20000 });
ok('next title: still in the room, no ad', !(await ad(a)));

await a.click('.friends-btn');
await a.click('[data-f-leave]');
ok('left: room forgotten', await a.evaluate(() => localStorage.getItem('sl-room') === null));
await go(a, 'slope/');
ok('ad back on the next page', await adRan(a));

await a.evaluate(() => localStorage.setItem('sl-room', JSON.stringify({ code: 'BCDFGH', name: 'Sam', expires: Date.now() - 1000 })));
await go(a, 'bloxorz/');
ok('ended room does not block the ad', await adRan(a));
ok('every page had the Social Bar code', patched >= 7, String(patched));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
