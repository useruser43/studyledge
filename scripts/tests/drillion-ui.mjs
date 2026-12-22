// Drillion in a real browser, inside its title page.
//   local Worker as in api.mjs, then: node scripts/tests/drillion-ui.mjs http://localhost:8787 [folder for screenshots]
// The files address is answered from ~/Documents/studyledge-files, so this tests
// the local copy; everything else outside is blocked.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
const [B, shots] = process.argv.slice(2);
const FILES = 'https://files.studyledge.com/', DIR = `${os.homedir()}/Documents/studyledge-files/`;
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css' };
let failed = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + i}`); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const errors = [], sent = [];
async function open(w, h) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: w, height: h });
  await page.setRequestInterception(true);
  // Firefox's driver can't read request bodies, so the page reports what it sends.
  await page.evaluateOnNewDocument(() => { const f = window.fetch; window.fetch = (u, o) => { if (u === '/api/d') console.log('SENT ' + o.body); return f(u, o); }; });
  page.on('console', (m) => { if (m.text().startsWith('SENT ')) sent.push(m.text().slice(5)); });
  page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith(FILES)) {
      if (/lists\/country\d+\.js/.test(u)) return r.respond({ status: 200, contentType: TYPES.js, body: '' }); // the copies below
      const f = DIR + decodeURIComponent(new URL(u).pathname.slice(1));
      return fs.existsSync(f) && fs.statSync(f).isFile() ? r.respond({ status: 200, contentType: TYPES[f.split('.').pop()] ?? 'application/octet-stream', body: fs.readFileSync(f) }) : r.respond({ status: 404, body: '' });
    }
    return u.startsWith(B) || u.startsWith('data:') ? r.continue() : r.abort();
  });
  await page.goto(`${B}/${ROOM}/drillion/`, { waitUntil: 'load' });
  for (let i = 0; i < 50; i++) { const f = page.frames().find((x) => x.url().includes('/apps/drillion/')); if (f && await f.evaluate(() => !!window.Scene && !document.getElementById('home').hidden).catch(() => false)) return { page, f }; await wait(100); }
  throw new Error('Drillion did not start');
}
const text = (f, id) => f.evaluate((i) => document.getElementById(i).textContent, id);
const hidden = (f, id) => f.evaluate((i) => document.getElementById(i).hidden, id);
const click = (f, id) => f.evaluate((i) => document.getElementById(i).click(), id);
const type = (f, v) => f.evaluate((t) => { document.getElementById('answer').value = t; document.getElementById('form').requestSubmit(); }, v);
const fits = (f) => f.evaluate(() => { const u = document.getElementById('ui'); return u.scrollHeight <= u.clientHeight + 1 && u.scrollWidth <= u.clientWidth + 1; });
const shot = (page, n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
// The first answer of a tier for the prompt on screen.
const answer = (f, tier) => f.evaluate((t) => { const q = document.getElementById('prompt').textContent, p = window.DRILLION_DATA.find((x) => x.q === q); return window.DRILLION_LISTS[p.id][t].split('|')[0].split('=')[0]; }, tier);

{
  const { page, f } = await open(1366, 768);
  await wait(300); await shot(page, 'ui-home');
  ok('start screen fits', await fits(f));
  await click(f, 'daily'); await wait(300);
  ok('daily asks a prompt', /^1 of 7/.test(await text(f, 'count')) && (await text(f, 'prompt')).length > 5);
  ok('prompt fits', await fits(f)); await shot(page, 'ui-prompt');
  await type(f, 'zzqqxxyy'); await wait(100);
  ok('nonsense refused, round goes on', /isn't on the list/.test(await text(f, 'hint')) && await hidden(f, 'strike'));
  await f.evaluate(() => [...document.querySelectorAll('#hint button')].at(-1).click()); await wait(400);
  ok('"Should it count?" reaches the server', sent.some((b) => /zzqqxxyy/.test(b ?? '')), JSON.stringify(sent));
  const top = await answer(f, 'D'), typo = top.length > 6 ? top.slice(0, 3) + top[4] + top[3] + top.slice(5) : top;
  await type(f, typo); await wait(1500);
  ok('top answer strikes', /One in a Drillion/.test(await text(f, 'strike-tier')) && /1,000 m/.test(await text(f, 'strike-points')), await text(f, 'strike-tier'));
  await shot(page, 'ui-strike');
  await wait(2500); ok('depth shows 1,000 m', (await text(f, 'depth')) === '1,000 m', await text(f, 'depth'));
  await click(f, 'next'); await wait(100);
  // Reload in the middle: same prompt, clock not refilled.
  const before = await text(f, 'prompt'); await wait(1500);
  await page.reload({ waitUntil: 'load' }); await wait(1500);
  const g = page.frames().find((x) => x.url().includes('/apps/drillion/'));
  await click(g, 'daily'); await wait(200);
  const width = await g.evaluate(() => Number(document.querySelector('#bar i').style.transform.match(/[\d.]+/)[0]));
  ok('reload keeps the daily and its clock', (await text(g, 'prompt')) === before && width < 0.92, `${width}`);
  for (const tier of ['T', 'B', 'G', 'M', 'T', 'B']) { await type(g, await answer(g, tier)); await wait(450); await click(g, 'next'); await wait(80); }
  await wait(2500); await shot(page, 'ui-end');
  ok('result adds up', /325 of 700/.test(await text(g, 'end-points')) && (await text(g, 'end-depth')) === '3,250 m', await text(g, 'end-points'));
  ok('daily score sent once', sent.filter((b) => /"v":325/.test(b ?? '')).length === 1, JSON.stringify(sent));
  await click(g, 'to-home'); await click(g, 'daily'); await wait(500);
  ok('daily cannot be redone', !(await hidden(g, 'end')) && /"again":true/.test(sent.at(-1)), sent.at(-1));
  await click(g, 'again'); await wait(200);
  ok('Infinite starts', /^1 of 7/.test(await text(g, 'count')) && await hidden(g, 'end'));
  await page.close();
}
{
  // Phone size, the clock running out, and "Did you mean".
  const { page, f } = await open(390, 760);
  await f.evaluate(async () => {
    await new Promise((done) => { const s = document.createElement('script'); s.src = 'lists/country.js?v=test'; s.onload = done; document.head.append(s); });
    const p = window.DRILLION_DATA.find((x) => x.id === 'country');
    for (let i = 0; i < 210; i++) window.DRILLION_LISTS['country' + i] = window.DRILLION_LISTS.country;
    window.DRILLION_DATA.splice(0, window.DRILLION_DATA.length, ...Array.from({ length: 210 }, (_, i) => ({ ...p, id: 'country' + i }))); });
  await click(f, 'endless'); await wait(400);
  ok('phone: prompt fits sideways', await f.evaluate(() => document.getElementById('ui').scrollWidth <= innerWidth));
  await type(f, 'iram'); await wait(150); await shot(page, 'ui-maybe');
  ok('"Did you mean" offers Iran and Iraq', /Did you mean/.test(await text(f, 'hint')) && /Iran\?/.test(await text(f, 'hint')) && /Iraq\?/.test(await text(f, 'hint')), await text(f, 'hint'));
  await type(f, ''); await wait(500);
  ok('Enter accepts the suggestion', !(await hidden(f, 'strike')) && /iram → Ira/.test(await text(f, 'strike-word')), await text(f, 'strike-word'));
  await click(f, 'next'); await wait(100);
  await f.evaluate(() => { const real = Date.now; Date.now = () => real() + 26000; }); await wait(400);
  ok("time's up gives nothing and moves on", /Time's up/.test(await text(f, 'strike-tier')) && /\+0 points/.test(await text(f, 'strike-points')), await text(f, 'strike-tier'));
  await page.close();
}
ok('no page errors', !errors.filter((e) => !/NetworkError|Content-Security-Policy/.test(e)).length, errors.slice(0, 4).join(' | '));
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
