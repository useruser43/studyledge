// Browser test of the title page additions (2026-12-14): More like this,
// thumbs up/down, and friend rooms between two separate visitors.
//   npm run dev:api   (fresh state: rm -rf .wrangler/state first)
//   node scripts/tests/friends-ui.mjs http://localhost:8787
// Every request that isn't to the local test server is blocked, so no real
// outside code loads.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const [B] = process.argv.slice(2);
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
let failed = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); if (!cond) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const errors = [];
async function visitor(width = 1366) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(B) || r.url().startsWith(B.replace('http', 'ws')) ? r.continue() : r.abort()));
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  return page;
}
// Another tab for the same visitor (same browser storage).
async function tabOf(page) {
  const t = await page.browserContext().newPage();
  await t.setViewport({ width: 1366, height: 800 });
  await t.setRequestInterception(true);
  t.on('request', (r) => (r.url().startsWith(B) || r.url().startsWith(B.replace('http', 'ws')) ? r.continue() : r.abort()));
  t.on('pageerror', (e) => errors.push(String(e.message || e)));
  return t;
}
const vis = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && !el.closest('[hidden]') && el.getClientRects().length > 0; }, sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() ?? null, sel);
const logText = (page) => page.evaluate(() => [...document.querySelectorAll('[data-f-log] li')].map((l) => l.textContent.trim()));

const a = await visitor();
await a.goto(`${B}/${ROOM}/moto-x3m/`, { waitUntil: 'load' });
await wait(2000);

// More like this
const similar = await a.evaluate(() => [...document.querySelectorAll('.more-like .tile')].map((t) => t.dataset.slug));
ok('more-like-row', similar.length >= 6 && !similar.includes('moto-x3m'), JSON.stringify(similar));
const cats = await a.evaluate(() => [...document.querySelectorAll('.more-like .tile')].map((t) => t.dataset.category));
ok('more-like-same-category', cats.filter((c) => c === 'Racing' || c === 'Driving').length >= 6, JSON.stringify(cats));

// Ratings
ok('rate-shown', await vis(a, '[data-rate]'));
ok('rate-prompt', (await text(a, '[data-rate-score]')) === 'Like it?', await text(a, '[data-rate-score]'));
await a.click('[data-vote="1"]');
await wait(800);
ok('rate-lit', await a.evaluate(() => document.querySelector('[data-vote="1"]').classList.contains('is-on')));
ok('rate-thanks', (await text(a, '[data-rate-score]')) === 'Thanks!', await text(a, '[data-rate-score]'));
await a.goto(a.url(), { waitUntil: 'load' }); // not reload(): a refresh goes to Google Classroom
await a.waitForFunction(() => document.querySelector('[data-vote="1"]').getAttribute('aria-pressed') === 'true' && document.querySelector('.friends-btn'), { timeout: 15000 }).catch(() => {});
ok('rate-remembered', await a.evaluate(() => document.querySelector('[data-vote="1"]').getAttribute('aria-pressed') === 'true'));

// Progress: the keep page is asked for on the file address (blocked here, but requested).
ok('persist-api', await a.evaluate(() => typeof navigator.storage?.persist === 'function'));
ok('keep-frame', await a.evaluate(() => !!document.querySelector('iframe[src$="/keep/index.html"]')));

// Friend room: A starts one.
ok('friends-btn', await vis(a, '.friends-btn'));
await a.click('.friends-btn');
ok('panel-open', await vis(a, '[data-friends]'));
await a.type('[data-f-name]', 'snap');
await a.click('[data-f-new]');
await a.waitForFunction(() => document.querySelector('[data-f-status]').textContent.trim() !== '', { timeout: 15000 }).catch(() => {});
ok('room-not-entered-bad-name', !(await vis(a, '[data-f-room]')) && /name/i.test(await text(a, '[data-f-status]')), await text(a, '[data-f-status]'));
await a.$eval('[data-f-name]', (el) => { el.value = ''; });
await a.type('[data-f-name]', 'Sam');
await a.click('[data-f-new]');
await wait(1500);
ok('room-entered', await vis(a, '[data-f-room]'));
const code = await text(a, '[data-f-codeval]');
ok('room-code', /^[A-Z]{6}$/.test(code ?? ''), String(code));

// B joins from another title.
const b = await visitor();
await b.goto(`${B}/${ROOM}/slope/`, { waitUntil: 'load' });
await wait(2000);
await b.click('.friends-btn');
await b.type('[data-f-name]', 'Ana');
await b.type('[data-f-code]', code.toLowerCase());
await b.click('[data-f-join]');
await wait(1500);
ok('b-entered', await vis(b, '[data-f-room]'));
const peopleA = await text(a, '[data-f-people]');
ok('a-sees-b-on-title', /Ana/.test(peopleA) && /Slope/.test(peopleA), peopleA);

await a.type('[data-f-msg]', 'race me now 🏁');
await a.keyboard.press('Enter');
await wait(800);
const bLog = await logText(b);
ok('b-gets-message', bLog.some((l) => l === 'Sam race me now 🏁'), JSON.stringify(bLog));
await wait(1100);
await b.type('[data-f-msg]', 'add me on snap');
await b.keyboard.press('Enter');
await wait(800);
ok('b-blocked-note', /contact/i.test(await text(b, '[data-f-note]')), await text(b, '[data-f-note]'));
ok('a-never-saw-it', !(await logText(a)).some((l) => /snap/.test(l)));

// Closing the panel and getting a message shows an unread count.
await a.click('[data-f-close]');
await wait(1100);
await b.type('[data-f-msg]', 'gg');
await b.keyboard.press('Enter');
await wait(800);
ok('unread-badge', (await text(a, '[data-f-unread]')) === '1', await text(a, '[data-f-unread]'));

// Drag the panel by its top strip; it stays there after moving pages.
await a.click('.friends-btn');
const head = await a.$eval('.friends__head', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + 60, y: r.top + 15 }; });
await a.mouse.move(head.x, head.y);
await a.mouse.down();
await a.mouse.move(head.x - 600, head.y - 300, { steps: 8 });
await a.mouse.up();
const moved = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top) }; });
ok('drag-moves', moved.x < 500 && moved.y < 250, JSON.stringify(moved));
// Grabbed 60px into the strip and dropped at the screen corner: the panel
// would hang off the left/top edge, so it's held at 0, 0.
const head2 = await a.$eval('.friends__head', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + 60, y: r.top + 15 }; });
await a.mouse.move(head2.x, head2.y);
await a.mouse.down();
await a.mouse.move(2, 2, { steps: 5 });
await a.mouse.up();
const clamped = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top) }; });
ok('drag-stays-on-screen', clamped.x === 0 && clamped.y === 0, JSON.stringify(clamped));
// Resize from the bottom-right corner: bigger, and never below the minimum.
const size = () => a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
const before = await size();
await a.mouse.move(before.w - 2, before.h - 2);
await a.mouse.down();
await a.mouse.move(before.w + 200, before.h + 150, { steps: 6 });
await a.mouse.up();
const bigger = await size();
ok('resize-bigger', bigger.w === before.w + 202 && bigger.h === before.h + 152 && bigger.x === 0 && bigger.y === 0, JSON.stringify({ before, bigger }));
await a.mouse.move(bigger.w - 2, bigger.h - 2);
await a.mouse.down();
await a.mouse.move(20, 20, { steps: 6 });
await a.mouse.up();
const tiny = await size();
ok('resize-minimum', tiny.w === 260 && tiny.h === 240, JSON.stringify(tiny));
// Top-left corner grows it up and left, keeping the bottom-right corner fixed.
await a.mouse.move(60, 15);
await a.mouse.down();
await a.mouse.move(360, 215, { steps: 6 });
await a.mouse.up();
const moved2 = await size();
await a.mouse.move(moved2.x + 2, moved2.y + 2);
await a.mouse.down();
await a.mouse.move(moved2.x - 98, moved2.y - 98, { steps: 6 });
await a.mouse.up();
const grown = await size();
ok('resize-from-top-left', grown.x === moved2.x - 100 && grown.y === moved2.y - 100 && grown.x + grown.w === moved2.x + moved2.w && grown.y + grown.h === moved2.y + moved2.h, JSON.stringify({ moved2, grown }));
const log = await a.$eval('[data-f-log]', (el) => el.getBoundingClientRect().height);
ok('log-fills-panel', log > 150, String(log));
// Back to 0,0 at a known size for the checks below.
await a.mouse.move(grown.x + 60, grown.y + 15);
await a.mouse.down();
await a.mouse.move(2, 2, { steps: 5 });
await a.mouse.up();
await a.click('[data-f-close]');

// The room follows A to another title, with history.
await a.goto(`${B}/${ROOM}/drift-boss/`, { waitUntil: 'load' });
await wait(2500);
await a.click('.friends-btn');
ok('room-follows', (await text(a, '[data-f-codeval]')) === code);
const kept = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top) }; });
ok('position-remembered', kept.x === 0 && kept.y === 0, JSON.stringify(kept));
const keptSize = await a.$eval('[data-friends]', (el) => Math.round(el.getBoundingClientRect().width));
ok('size-remembered', keptSize === 360, String(keptSize));
await a.click('.friends__head', { count: 2 });
const reset = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { gap: Math.round(document.documentElement.clientWidth - r.right), w: Math.round(r.width) }; });
ok('double-click-resets', reset.gap === 12 && reset.w === 320, JSON.stringify(reset));
ok('history-after-move', (await logText(a)).some((l) => l === 'Ana gg'), JSON.stringify(await logText(a)));
await wait(500);
ok('b-sees-a-moved', /Drift Boss/.test(await text(b, '[data-f-people]')), await text(b, '[data-f-people]'));

// Bug 2026-12-15: opening another title while the old page's connection is
// still open booted you ("someone already has that name"). A second tab keeps
// the old connection open for sure: it must take over, not be refused.
const a2 = await tabOf(a);
await a2.goto(`${B}/${ROOM}/slope/`, { waitUntil: 'load' });
await wait(2500);
await a2.click('.friends-btn');
ok('second-page-still-in-room', (await vis(a2, '[data-f-room]')) && (await text(a2, '[data-f-codeval]')) === code, await text(a2, '[data-f-status]'));
ok('second-page-not-booted', !/already has that name/i.test((await text(a2, '[data-f-status]')) + (await text(a, '[data-f-status]'))));
ok('first-page-told-moved', /other tab/i.test(await text(a, '[data-f-note]')), await text(a, '[data-f-note]'));
await wait(500);
const bPeople = await text(b, '[data-f-people]');
ok('sam-listed-once', (bPeople.match(/Sam/g) ?? []).length === 1 && /Sam · here/.test(bPeople), bPeople);
await a2.close();
await a.bringToFront();
// Coming back to the tab already brings the chat back; click only if the note is still there.
if (await text(a, '[data-f-note]')) await a.click('[data-f-note]');
await wait(1500);
ok('first-page-takes-back', (await vis(a, '[data-f-room]')) && !(await text(a, '[data-f-note]')), await text(a, '[data-f-note]'));

// Bug 2026-12-15: the panel showed under a side box. Put a large box
// with the highest possible z-index right where the panel is: the panel
// (browser top layer) must still be what's on top.
await a.evaluate(() => {
  const r = document.querySelector('[data-friends]').getBoundingClientRect();
  const box = document.createElement('aside');
  box.className = 'fake-cover';
  Object.assign(box.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: '300px', height: '600px', background: 'red', zIndex: '2147483647', opacity: '1' });
  document.body.append(box);
});
const onTop = await a.evaluate(() => {
  const r = document.querySelector('[data-friends]').getBoundingClientRect();
  return [[r.left + 30, r.top + 30], [r.left + r.width / 2, r.top + r.height / 2], [r.right - 20, r.bottom - 20]].every(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-friends]'));
});
ok('panel-over-everything', onTop);
ok('panel-top-layer', await a.evaluate(() => { try { return document.querySelector('[data-friends]').matches(':popover-open'); } catch { return 'no popover support'; } }));
await a.evaluate(() => document.querySelector('.fake-cover').remove());

// The shelf has the button too; someone there shows as "on the shelf".
const c = await visitor();
await c.goto(`${B}/${ROOM}/`, { waitUntil: 'load' });
await wait(2000);
ok('shelf-friends-btn', await vis(c, '.shelf-bar .friends-btn'));
await c.click('.friends-btn');
await c.type('[data-f-name]', 'Kai');
await c.type('[data-f-code]', code);
await c.click('[data-f-join]');
await wait(1500);
ok('shelf-joined', await vis(c, '[data-f-room]'));
await wait(500);
ok('b-sees-shelf', /Kai · on the shelf/.test(await text(b, '[data-f-people]')), await text(b, '[data-f-people]'));
if (process.env.SHOT_DIR) await c.screenshot({ path: process.env.SHOT_DIR + '/shelf.png' });

// Leave.
await a.click('[data-f-leave]');
await wait(800);
ok('left', !(await vis(a, '[data-f-room]')) && (await a.evaluate(() => localStorage.getItem('sl-room'))) === null);
await wait(500);
ok('b-sees-a-left', !/Sam/.test(await text(b, '[data-f-people]')), await text(b, '[data-f-people]'));

// Bug 2026-12-15: some titles size themselves once and sat in a corner in
// fullscreen. Stand-in titles with the real helper (SHIM in the clean script):
// a fixed-size one must be zoomed to fill the screen, one that follows the
// new size must be left alone.
const SHIM = execFileSync('python3', ['-c', "import importlib.util as u;s=u.spec_from_file_location('c','scripts/clean-html-title.py');m=u.module_from_spec(s);s.loader.exec_module(m);print(m.SHIM)"], { encoding: 'utf8' }).trim();
for (const [kind, body] of [
  ['fixed', '<canvas width="400" height="225" style="width:400px;height:225px;display:block"></canvas>'],
  ['follows', '<canvas style="width:100vw;height:100vh;display:block"></canvas>'],
]) {
  const f = await visitor();
  await f.goto(`${B}/${ROOM}/slope/`, { waitUntil: 'load' });
  await f.evaluate((html) => { const fr = document.querySelector('[data-frame]'); fr.removeAttribute('src'); fr.srcdoc = '<!doctype html><html><head>' + html; }, SHIM + '</head><body style="margin:0">' + body);
  await wait(1000);
  await f.click('[data-fullscreen]');
  await wait(2000);
  const fs = await f.evaluate(() => !!document.fullscreenElement);
  if (!fs) { console.log(`SKIP fullscreen-${kind} (this browser refused fullscreen)`); await f.browserContext().close(); continue; }
  const st = await f.evaluate(() => { const fr = document.querySelector('[data-frame]'); const r = fr.getBoundingClientRect(); return { t: fr.style.transform, w: Math.round(r.width), h: Math.round(r.height), sw: innerWidth, sh: innerHeight }; });
  if (kind === 'fixed') ok('fullscreen-fixed-zoomed', /^scale\(/.test(st.t) && (st.w >= st.sw - 2 || st.h >= st.sh - 2), JSON.stringify(st));
  else ok('fullscreen-follows-untouched', st.t === '' && st.w === st.sw, JSON.stringify(st));
  await f.evaluate(() => document.exitFullscreen());
  await wait(600);
  ok(`fullscreen-${kind}-exit-restores`, await f.evaluate(() => document.querySelector('[data-frame]').style.transform === ''));
  await f.browserContext().close();
}

// Phone width: panel spans the bottom.
const p = await visitor(390);
await p.goto(`${B}/${ROOM}/slope/`, { waitUntil: 'load' });
await wait(2000);
await p.click('.friends-btn');
const box = await p.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { l: r.left, w: r.width }; });
ok('phone-full-width', box.l === 0 && box.w === 390, JSON.stringify(box));
await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/phone.png' : '/dev/null' }).catch(() => {});
if (process.env.SHOT_DIR) { await b.screenshot({ path: process.env.SHOT_DIR + '/room.png' }); }

ok('no-page-errors', errors.length === 0, JSON.stringify(errors.slice(0, 5)));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
