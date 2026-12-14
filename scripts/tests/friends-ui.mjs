// Browser test of the title page additions (2026-12-14): More like this,
// thumbs up/down, and friend rooms between two separate visitors.
//   npm run dev:api   (fresh state: rm -rf .wrangler/state first)
//   node scripts/tests/friends-ui.mjs http://localhost:8787
// Every request that isn't to the local test server is blocked, so no real
// ads load (they would pollute the Adsterra stats).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const [B] = process.argv.slice(2);
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
let failed = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); if (!cond) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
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
await a.reload({ waitUntil: 'load' });
await wait(1500);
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
await wait(1200);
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
await a.click('[data-f-close]');

// The room follows A to another title, with history.
await a.goto(`${B}/${ROOM}/drift-boss/`, { waitUntil: 'load' });
await wait(2500);
await a.click('.friends-btn');
ok('room-follows', (await text(a, '[data-f-codeval]')) === code);
const kept = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top) }; });
ok('position-remembered', kept.x === 0 && kept.y === 0, JSON.stringify(kept));
await a.click('.friends__head', { count: 2 });
const reset = await a.$eval('[data-friends]', (el) => { const r = el.getBoundingClientRect(); return Math.round(innerWidth - r.right); });
ok('double-click-resets', reset === 12, String(reset));
ok('history-after-move', (await logText(a)).some((l) => l === 'Ana gg'), JSON.stringify(await logText(a)));
await wait(500);
ok('b-sees-a-moved', /Drift Boss/.test(await text(b, '[data-f-people]')), await text(b, '[data-f-people]'));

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
